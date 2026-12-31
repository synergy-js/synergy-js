import { Infusion, getActiveContainer, type Provider } from "@synergy-js/infusion"
import { Err, Ok, err, isAppError, ok, tryAsync, type AppError, type Result } from "@synergy-js/verdict"
import type {
	FetchHandler,
	FetchHandlerOptions,
	InterceptorFn,
	RequestHandler,
	RequestScope,
	RouteDefinition,
	RouteSegment,
} from "../types.ts"

export const joinPaths = (...parts: string[]): string => {
	const segments = parts.flatMap((part) => part.split("/").filter(Boolean))
	return `/${segments.join("/")}`
}

const isValidParamName = (name: string): boolean => {
	if (name.length === 0) return false

	const isStart = (char: string): boolean => {
		const code = char.charCodeAt(0)
		return char === "_" || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
	}

	const isPart = (char: string): boolean => {
		const code = char.charCodeAt(0)
		return isStart(char) || (code >= 48 && code <= 57)
	}

	if (!isStart(name[0] ?? "")) {
		return false
	}

	for (let index = 1; index < name.length; index++) {
		if (!isPart(name[index] ?? "")) {
			return false
		}
	}

	return true
}

export const compilePath = (path: string): { segments: RouteSegment[] } => {
	const names = new Set<string>()
	const segments: RouteSegment[] = []

	for (const rawSegment of path.split("/").filter(Boolean)) {
		if (rawSegment.startsWith(":")) {
			const name = rawSegment.slice(1)
			if (!isValidParamName(name)) {
				throw new Error(`Invalid route parameter "${name}" in "${path}"`)
			}
			if (names.has(name)) {
				throw new Error(`Duplicate route parameter "${name}" in "${path}"`)
			}

			names.add(name)
			segments.push({kind: "param", name})
			continue
		}

		let value: string
		try {
			value = decodeURIComponent(rawSegment)
		} catch {
			throw new Error(`Invalid encoded path segment in "${path}"`)
		}

		segments.push({kind: "literal", value})
	}

	return {segments}
}

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" }
const TEXT_HEADERS = { "content-type": "text/plain; charset=utf-8" }

const errorToResponse = (error: AppError): Response => {
	const status = error.status ?? 400
	return new Response(
		JSON.stringify({
			error: {
				code: error.code,
				message: error.message,
				...(error.context !== undefined && { context: error.context }),
				...(error.help !== undefined && { help: error.help }),
			},
		}),
		{ status, headers: JSON_HEADERS },
	)
}

const _toResponse = (result: unknown): Response => {
	// Unwrap Verdict Result<T, AppError> automatically
	if (result instanceof Ok) {
		return _toResponse(result.value)
	}
	if (result instanceof Err) {
		const e = result.error
		if (isAppError(e)) {
			return errorToResponse(e)
		}
		return errorToResponse({
			code: "HANDLER_ERROR",
			message: e instanceof Error ? e.message : String(e),
			status: 500,
		})
	}

	if (result == null) {
		return new Response(null, { status: 204 })
	}

	if (typeof result === "string") {
		return new Response(result, { headers: TEXT_HEADERS })
	}

	if (typeof result === "object") {
		if (result instanceof Response) {
			return result
		}

		const ctor = (result as object).constructor
		if (ctor === Object || ctor === Array || ctor === undefined) {
			return new Response(JSON.stringify(result), { headers: JSON_HEADERS })
		}

		if (
			ctor === ReadableStream ||
			ctor === ArrayBuffer ||
			ctor === Blob ||
			ctor === FormData ||
			ArrayBuffer.isView(result)
		) {
			return new Response(result as BodyInit)
		}
	}

	return new Response(JSON.stringify(result), { headers: JSON_HEADERS })
}

const _parseArgs = async (
	req: Request,
	url: URL,
	route: RouteDefinition,
	values: readonly string[],
): Promise<Result<unknown[], AppError>> => {
	if (route.isRpc) {
		const parsed = await tryAsync(async () => (req.body ? await req.json() : []), "INVALID_RPC_BODY")
		if (parsed.isErr()) {
			return err({ ...parsed.error, status: 400, help: "send a valid JSON array for RPC arguments" })
		}
		return ok(Array.isArray(parsed.value) ? parsed.value : [parsed.value])
	}

	if (req.method === "GET" || req.method === "HEAD" || req.method === "DELETE") {
		if (!url.search && !route.queryCodec) return ok(values as unknown[])

		const query: Record<string, string | string[]> = {}
		for (const [k, v] of url.searchParams) {
			const prev = query[k]
			query[k] = prev === undefined ? v : Array.isArray(prev) ? (prev.push(v), prev) : [prev, v]
		}

		if (route.queryCodec) {
			const decoded = route.queryCodec.decode(query)
			if (decoded.isErr()) {
				return err({ ...decoded.error, code: "INVALID_QUERY_PARAMS", status: 400 })
			}
			return ok([...values, decoded.value])
		}

		return ok([...values, query])
	}

	const type = req.headers.get("content-type") ?? ""
	if (type.includes("application/json")) {
		const rawBody = await tryAsync(() => req.json(), "INVALID_JSON_BODY")
		if (rawBody.isErr()) {
			return err({
				code: "INVALID_JSON_BODY",
				message: "Malformed JSON request body",
				status: 400,
				help: "ensure the request payload is valid UTF-8 JSON",
			})
		}

		if (route.bodyCodec) {
			const decoded = route.bodyCodec.decode(rawBody.value)
			if (decoded.isErr()) {
				return err({ ...decoded.error, code: "INVALID_REQUEST_BODY", status: 400 })
			}
			return ok([...values, decoded.value])
		}

		return ok([...values, rawBody.value])
	}

	if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
		const formRes = await tryAsync(() => req.formData(), "INVALID_FORM_DATA")
		if (formRes.isErr()) {
			return err({ ...formRes.error, status: 400 })
		}
		return ok([...values, formRes.value])
	}

	return ok(values as unknown[])
}

const createInfusionScope = (root: Infusion, providers?: readonly Provider[]): RequestScope => {
	const child = root.createChild(providers)
	return {
		resolve: (target) => child.get(target),
		run: (fn) => child.runAsync(fn),
		destroy: () => child.destroy(),
		[Symbol.asyncDispose]: () => child.destroy(),
	}
}

export const createFetchHandler = ({
									   router,
									   appInterceptors = [],
									   container,
									   createScope,
								   }: FetchHandlerOptions): FetchHandler => {
	const hasAppInterceptors = appInterceptors.length > 0
	const rootDi = container ?? getActiveContainer()

	return async (request: Request): Promise<Response> => {
		const url = new URL(request.url)
		const match = router.match(request.method, url.pathname)

		if (!match) {
			return errorToResponse({
				code: "ROUTE_NOT_FOUND",
				message: `Route [${request.method}:${url.pathname}] Not Found`,
				status: 404,
			})
		}

		const { route, values } = match
		const routeInterceptors = route.interceptors ?? []
		const scope = createScope
			? createScope(route.providers)
			: createInfusionScope(rootDi, route.providers)

		// `await using` guarantees `scope[Symbol.asyncDispose]()` / `destroy()` runs via Sentinel
			await using _scopeGuard: AsyncDisposable = {
				async [Symbol.asyncDispose]() {
					await (scope[Symbol.asyncDispose]?.() ?? scope.destroy?.())
				},
			}

		const invokeRoute = async (req: Request): Promise<unknown> => {
			const controller = scope.resolve(route.controller)
			const argsRes = await _parseArgs(req, url, route, values)
			if (argsRes.isErr()) {
				return argsRes
			}
			return route.originalMethod.apply(controller, argsRes.value)
		}

		const execute = async (): Promise<unknown> => {
			if (!hasAppInterceptors && routeInterceptors.length === 0) {
				return invokeRoute(request)
			}

			const chain: readonly InterceptorFn[] = !hasAppInterceptors
				? routeInterceptors
				: routeInterceptors.length === 0
					? appInterceptors
					: [...appInterceptors, ...routeInterceptors]

			let dispatch: RequestHandler = (req) => invokeRoute(req)

			for (let i = chain.length - 1; i >= 0; i--) {
				const fn = chain[i]!
				const next = dispatch
				dispatch = async (req) => fn(req, (nextReq = req) => next(nextReq))
			}


			return dispatch(request)
		}

		const outcome = await tryAsync(() => scope.run(execute), "INTERNAL_SERVER_ERROR")

		if (outcome.isErr()) {
			const e = outcome.error
			return errorToResponse(
				isAppError(e.cause)
					? { ...e.cause, status: e.cause.status ?? 500 }
					: {
						code: "INTERNAL_SERVER_ERROR",
						message: e.cause instanceof Error ? e.cause.message : e.message,
						status: 500,
					},
			)
		}

		return _toResponse(outcome.value)
	}
}
