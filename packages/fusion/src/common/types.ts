import type { IncomingMessage, ServerResponse } from "node:http"
import type { Codec, Infer } from "@synergy-js/codec"

export interface FusionServerFunctionMetadata {
	id: string
	method: string
	sourcePath: string
}

export interface ServerManifestEntry {
	file: string
	export: string
}

export type ServerFunctionManifest = Record<string, ServerManifestEntry>

export type ServerModule = Record<string, (...args: never[]) => unknown>


export type ConnectMiddlewareHandler = (
	req: IncomingMessage,
	res: ServerResponse,
	next: (err?: unknown) => void,
) => void

export interface MiddlewareServer {
	use: (handler: ConnectMiddlewareHandler) => unknown
}

export interface ClientStubResult {
	code: string
	functions: FusionServerFunctionMetadata[]
}

export interface GeneratedServerAssets {
	manifestJson: string
	modules: Array<{ fileName: string; code: string }>
}

export interface ServerFnSpec<
	TInput extends Codec<any, any> | undefined = undefined,
	TOutput extends Codec<any, any> | undefined = undefined,
> {
	input?: TInput
	output?: TOutput
	handler: (
		input: TInput extends Codec<any, any> ? Infer<TInput> : void,
	) =>
		| Promise<TOutput extends Codec<any, any> ? Infer<TOutput> : unknown>
		| (TOutput extends Codec<any, any> ? Infer<TOutput> : unknown)
}

export type CompiledServerFn<
	TInput extends Codec<any, any> | undefined,
	TOutput extends Codec<any, any> | undefined,
> = ((
	...args: TInput extends Codec<any, any> ? [input: Infer<TInput>] : []
) => Promise<TOutput extends Codec<any, any> ? Infer<TOutput> : unknown>) & {
	readonly _fusionSpec: ServerFnSpec<TInput, TOutput>
}

export const serverFn = <
	TInput extends Codec<any, any> | undefined = undefined,
	TOutput extends Codec<any, any> | undefined = undefined,
>(
	spec: ServerFnSpec<TInput, TOutput>,
): CompiledServerFn<TInput, TOutput> => {
	const fn = async (
		...args: TInput extends Codec<any, any> ? [input: Infer<TInput>] : []
	) => spec.handler(args[0] as never)

	Object.defineProperty(fn, "_fusionSpec", {
		value: spec,
		enumerable: false,
	})

	return fn as unknown as CompiledServerFn<TInput, TOutput>
}

export const DEFAULT_RPC_ROUTE = "/fusion/rpc"

export interface RpcRawResponse {
	status: number
	contentType: "application/json" | "application/octet-stream"
	body: string | Uint8Array<ArrayBuffer>
}

export type MaybeSpecFn = ((...args: unknown[]) => unknown) & {
	readonly _fusionSpec?: ServerFnSpec<Codec<any, any> | undefined, Codec<any, any> | undefined>
}