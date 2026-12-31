import { s } from "@synergy-js/codec"
import { type AppError, err, isAppError, ok, type Result, tryAsync } from "@synergy-js/verdict"
import {readFileSync} from "node:fs"
import {dirname, resolve} from "node:path"
import {pathToFileURL} from "node:url"
import type {ServerFunctionManifest, ServerModule, RpcRawResponse, MaybeSpecFn} from "./types.ts"


const RpcErrorCodec = s.object({
	error: s.object({
		code: s.optional(s.string()),
		message: s.string(),
	}),
})

export const jsonError = (status: number, code: string | undefined, message: string): RpcRawResponse => ({
	status,
	contentType: "application/json",
	body: RpcErrorCodec.toJSON({ error: { code, message } }),
})

export const executeRpc = async (
	rawPayloadInput: unknown | PromiseLike<unknown>,
	resolveTarget: () => PromiseLike<Result<unknown, AppError>> | Result<unknown, AppError>,
): Promise<RpcRawResponse> => {
	const payloadRes = await tryAsync(() => Promise.resolve(rawPayloadInput), {
		mapError: (cause): AppError => ({
			code: "INVALID_RPC_PAYLOAD",
			message: cause instanceof Error ? cause.message : "Invalid JSON request body.",
			status: 400,
			cause,
		}),
	})
	if (payloadRes.isErr()) {
		return jsonError(400, payloadRes.error.code, payloadRes.error.message)
	}

	const targetRes = await resolveTarget()
	if (targetRes.isErr()) {
		return jsonError(targetRes.error.status ?? 500, targetRes.error.code, targetRes.error.message)
	}

	const fn = targetRes.value as MaybeSpecFn
	if (typeof fn !== "function") {
		return jsonError(500, "INVALID_SERVER_EXPORT", "Resolved RPC target is not an executable function.")
	}

	const rawPayload = payloadRes.value
	const spec = fn._fusionSpec
	let callArgs: unknown[]

	if (spec?.input) {
		const rawInput = Array.isArray(rawPayload) ? rawPayload[0] : rawPayload
		const decoded = spec.input.decode(rawInput)
		if (decoded.isErr()) {
			return jsonError(400, decoded.error.code ?? "DECODE_ERROR", decoded.error.message)
		}
		callArgs = [decoded.value]
	}
	else {
		if (!Array.isArray(rawPayload)) {
			return jsonError(400, "INVALID_RPC_PAYLOAD", "RPC request body must be a JSON array of arguments.")
		}
		callArgs = rawPayload
	}

	const execRes = await tryAsync(() => Promise.resolve(fn(...callArgs)), {
		mapError: (cause): AppError =>
			isAppError(cause)
				? cause
				: {
					code: "SERVER_FN_EXECUTION_ERROR",
					message: cause instanceof Error ? cause.message : String(cause),
					status: 500,
					cause,
				},
	})

	if (execRes.isErr()) {
		return jsonError(execRes.error.status ?? 500, execRes.error.code, execRes.error.message)
	}

	const result = execRes.value
	if (spec?.output) {
		return {
			status: 200,
			contentType: "application/json",
			body: `{"result":${spec.output.toJSON(result)}}`,
		}
	}

	return {
		status: 200,
		contentType: "application/json",
		body: JSON.stringify({ result }),
	}
}

export const useDevServerFnHandler = async (
	rawPayloadInput: unknown | PromiseLike<unknown>,
	filePath: string,
	targetMethod: string,
): Promise<RpcRawResponse> => {
	return executeRpc(rawPayloadInput, () =>
		tryAsync(() => import(`${filePath}?t=${Date.now()}`) as Promise<ServerModule>, {
			mapError: (cause): AppError => ({
				code: "MODULE_IMPORT_FAILED",
				message: cause instanceof Error ? cause.message : String(cause),
				status: 500,
				cause,
			}),
		}).andThen((serverModule) => {
			const fn = serverModule[targetMethod]
			return typeof fn === "function"
				? ok(fn)
				: err<AppError>({
					code: "INVALID_SERVER_EXPORT",
					message: `Export '${targetMethod}' in ${filePath} is not an executable function.`,
					status: 500,
				})
		}),
	)
}

export type RpcRequestInput = Request | { readonly req: Request } | { readonly request: Request }
export type RpcHandler = (input: RpcRequestInput) => Promise<Response>

export const createRpcHandler = (manifestPath: string): RpcHandler => {
	const resolvedManifestPath = resolve(manifestPath)
	const manifestDir = dirname(resolvedManifestPath)
	const manifest = JSON.parse(readFileSync(resolvedManifestPath, "utf-8")) as ServerFunctionManifest
	const cache = new Map<string, ServerModule>()

	return async (input: RpcRequestInput): Promise<Response> => {
		const request =
			input instanceof Request
				? input
				: "request" in input
					? input.request
					: input.req

		const id = new URL(request.url).searchParams.get("id")
		const entry = id ? manifest[id] : undefined

		const rpcRes =
			request.method !== "POST"
				? jsonError(405, "METHOD_NOT_ALLOWED", "RPC requests must use POST.")
				: !id
					? jsonError(400, "MISSING_RPC_ID", "Missing required 'id' query parameter.")
					: !entry
						? jsonError(404, "RPC_NOT_FOUND", `Unknown server function '${id}'.`)
						: await executeRpc(request.json(), async () => {
							let mod = cache.get(entry.file)
							if (!mod) {
								const targetUrl = pathToFileURL(resolve(manifestDir, entry.file)).href
								const loaded = await tryAsync(() => import(targetUrl) as Promise<ServerModule>, {
									mapError: (cause): AppError => ({
										code: "MODULE_IMPORT_FAILED",
										message: cause instanceof Error ? cause.message : String(cause),
										status: 500,
										cause,
									}),
								})
								if (loaded.isErr()) return loaded
								mod = loaded.value
								cache.set(entry.file, mod)
							}

							const fn = mod[entry.export]
							return typeof fn === "function"
								? ok(fn)
								: err<AppError>({
									code: "INVALID_SERVER_EXPORT",
									message: `Export '${entry.export}' in ${entry.file} is not an executable function.`,
									status: 500,
								})
						})

		return new Response(rpcRes.body, {
			status: rpcRes.status,
			headers: { "Content-Type": rpcRes.contentType },
		})
	}
}