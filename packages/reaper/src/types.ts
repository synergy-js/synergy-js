import type { AppError, Result } from "@synergy-js/verdict"

export type CleanupFn = () => void | Promise<unknown>

export type DeferFn = (cleanup: CleanupFn, label?: string) => void

export interface ManagedResource<T> extends AsyncDisposable {
	readonly value: T
	use<R>(fn: (value: T) => R | Promise<R>): Promise<Result<R, AppError>>
	release(): Promise<void>
}

export interface ScopeOptions {
	/** Optional name for diagnostics when cleanup fails */
	name?: string
}
