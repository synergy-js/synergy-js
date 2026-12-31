import type { AsyncLocalStorage as NodeAsyncLocalStorage } from "node:async_hooks"
import type { AppError, Result } from "@synergy-js/verdict"
import type { Infusion } from "./infusion.ts"
import type { ProviderToken } from "./injection-token.ts"
import type { InjectOptions } from "./types.ts"

const asyncHooks =
	typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
		? (process.getBuiltinModule("node:async_hooks") as typeof import("node:async_hooks") | undefined)
		: undefined

export const asyncContext: NodeAsyncLocalStorage<Infusion> | undefined = asyncHooks
	? new asyncHooks.AsyncLocalStorage<Infusion>()
	: undefined

let activeContainer: Infusion | undefined
let externalResolver: (() => Infusion | undefined) | undefined
let fallbackRoot: Infusion | undefined

export const setRootContainer = (root: Infusion): void => {
	fallbackRoot = root
}

export const getActiveSyncContainer = (): Infusion | undefined => activeContainer

export const setActiveSyncContainer = (container: Infusion | undefined): void => {
	activeContainer = container
}

/** Optional hook for custom context resolvers (e.g., UI reactive owner trees). */
export const setContextResolver = (resolver: (() => Infusion | undefined) | undefined): void => {
	externalResolver = resolver
}

export const getActiveContainer = (): Infusion => {
	const resolved = activeContainer ?? asyncContext?.getStore() ?? externalResolver?.() ?? fallbackRoot
	if (!resolved) {
		throw new Error("[Dependency Injection] Root Infusion container has not been initialized.")
	}
	return resolved
}

export function inject<T>(token: ProviderToken<T>): T
export function inject<T>(token: ProviderToken<T>, options: InjectOptions & { optional: true }): T | null
export function inject<T>(token: ProviderToken<T>, options?: InjectOptions): T
export function inject<T>(token: ProviderToken<T>, options?: InjectOptions): T | null {
	return getActiveContainer().get(token, options)
}

export const tryInject = <T>(token: ProviderToken<T>, options?: InjectOptions): Result<T, AppError> =>
	getActiveContainer().tryGet(token, options)
