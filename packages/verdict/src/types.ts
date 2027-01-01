import { Err } from "./err.ts"
import { Ok } from "./ok.ts"

/** A value that is either a successful `Ok<T>` or a failed `Err<E>`. */
export type Result<T, E> = Ok<T> | Err<E>

/** Structured error shape used by Verdict helpers and supported by Nexus/HTTP integrations. */
export interface AppError {
	/** A stable, uppercase string code for machine filtering (e.g., 'AUTH_FAILED') */
	code: string
	/** A human-readable description for diagnostics or user-facing handling. */
	message: string
	/** Optional HTTP status code for API layer consistency */
	status?: number
	/** Optional debugging metadata or original system error details */
	context?: Record<string, unknown>
	/** Original thrown value, when the error wraps an exception. */
	cause?: unknown
	/** Optional single-line user-land call site (`file:line:col`) */
	origin?: string
	/** Optional additional context rendered as `= note: ...` */
	note?: string
	/** Optional actionable fix suggestion rendered as `= help: ...` */
	help?: string
}

/**
 * Extracts the "Ok" type from a Result
 * @template T ok
 * @template R
 * @example
 * ```ts
 * // If you are consuming a third-party function or an internal API, you can grab its return types automatically
 *
 * declare function fetchUserProfile(): Result<{ id: string; avatar: string }, HttpError>
 *
 * // TypeScript automatically extracts the exact shapes!
 * type UserProfileShape = InferOk<ReturnType<typeof fetchUserProfile>> // { id: string; avatar: string }
 * type UserErrorShape  = InferErr<ReturnType<typeof fetchUserProfile>> // HttpError
 * ```
 */
export type InferOk<R> = R extends Result<infer T, any> ? T : never;

/**
 * Extracts the "Err" type from a Result
 * @template R
 * @template E
 * @example
 * ```ts
 * // If you are consuming a third-party function or an internal API, you can grab its return types automatically
 *
 * declare function fetchUserProfile(): Result<{ id: string; avatar: string }, HttpError>
 *
 * // TypeScript automatically extracts the exact shapes!
 * type UserProfileShape = InferOk<ReturnType<typeof fetchUserProfile>> // { id: string; avatar: string }
 * type UserErrorShape  = InferErr<ReturnType<typeof fetchUserProfile>> // HttpError
 * ```
 */
export type InferErr<R> = R extends Result<any, infer E> ? E : never;

/** Go-style tuple representation returned by `Result.toTuple()`. */
export type ResultTuple<T, E> = [error: null, data: T] | [error: E, data: null]

/** Retry, cancellation, and error-mapping controls for `tryAsync`. */
export interface RetryOptions<E = AppError> {
	/** Maximum total calls to the operation, including the first call. Defaults to 1. */
	attempts?: number
	/** Delay before the first retry, in milliseconds. Defaults to 0. */
	delayMs?: number
	/** Multiplier applied to the delay after each retry. Defaults to 1. */
	backoffFactor?: number
	/** Randomize each delay between 0.8× and 1.2× its calculated value. */
	withJitter?: boolean
	/** Stop before another attempt and interrupt retry delays when aborted. */
	signal?: AbortSignal
	/** Return false to stop retrying after this failure. Attempt count starts at 1. */
	shouldRetry?: (err: unknown, attempt: number) => boolean
	/** Convert a thrown value, including abort reasons, to the desired error type. */
	mapError?: (cause: unknown) => E
}

/** Options accepted by `tryAsync`. */
export type TryAsyncOptions<E = AppError> = RetryOptions<E>

/** Subset of V8 CallSite used when capturing a source origin. */
export interface CallSite {
	getFileName(): string | null
	getLineNumber(): number | null
	getColumnNumber(): number | null
}

/** Runtime Error capabilities used by `captureOrigin`. */
export interface V8ErrorConstructor {
	stackTraceLimit: number
	prepareStackTrace?: (err: Error, stackTraces: CallSite[]) => unknown
	captureStackTrace?: (targetObject: object, constructorOpt?: Function) => void
}

/** Formatting controls accepted by `formatError` and `Err.format`/`print`. */
export interface FormatErrorOptions {
	/** Include the `--> file:line:col` origin line (defaults to true) */
	showOrigin?: boolean
	/** Force ANSI colors on or off (defaults to respecting `NO_COLOR`) */
	color?: boolean
}

