/** Async helpers, PromiseLike Result wrapper, and retryable operations. */
export { pipeAsync, ResultAsync, tryAsync } from "./async-helpers.ts"
/** Synchronous pipelines and exception-safe execution. */
export { pipeSync, SyncPipeline, trySync } from "./sync-helpers.ts"
/** Success result constructor and factory. */
export { Ok, ok } from "./ok.ts"
/** Failure result constructor and factory. */
export { Err, err } from "./err.ts"
/** Result, structured error, retry, and inference types. */
export type { TryAsyncOptions, AppError, Result, InferErr, InferOk, ResultTuple, RetryOptions } from "./types.ts"
/** Result aggregation, error guards, and nullable-value conversion. */
export { all, isAppError, result, fromNullable, captureOrigin, formatPanicMessage } from "./utils.ts"

/** Match Result values or discriminated unions and construct tagged variants. */
export { match, matchBy, variant } from "./match.ts"

/** Render structured application errors as diagnostic text. */
export { formatError } from "./format.ts"