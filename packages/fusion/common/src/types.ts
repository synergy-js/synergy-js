import type { IncomingMessage, ServerResponse } from "node:http"

export interface FusionServerFunctionMetadata {
	id: string
	method: string
	sourcePath: string
}

export type ServerModule = Record<string, (...args: unknown[]) => unknown>

export type RuntimeEnvironment = "bun" | "node"

export type Preset = (RuntimeEnvironment | "cloudflare-workers" | "generic") & (string & {})

export interface PluginOptions {
	preset: Preset
}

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
	entryCode: string
	modules: Array<{ fileName: string; code: string }>
}