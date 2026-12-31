import type { AppError, Result, ResultAsync } from "@synergy-js/verdict"

export type DropFn<T> = (value: T) => void | PromiseLike<unknown>
export type SyncDropFn<T> = (value: T) => void

export type CleanupFn = () => void | PromiseLike<unknown>
export type SyncCleanupFn = () => void

export type DeferFn = (cleanup: CleanupFn, label?: string) => void
export type SyncDeferFn = (cleanup: SyncCleanupFn, label?: string) => void

export type UnwrapScopeResult<TOut> =
	Awaited<TOut> extends Result<infer T, infer E>
		? ResultAsync<T, E | AppError>
		: ResultAsync<Awaited<TOut>, AppError>

export type UnwrapSyncScopeResult<TOut> =
	TOut extends Result<infer T, infer E>
		? Result<T, E | AppError>
		: Result<TOut, AppError>

export interface ScopeOptions {
	/** Optional name for diagnostics when drop handlers fail */
	name?: string
}

export interface CleanupEntry<TFn> {
	fn: TFn
	label?: string
}