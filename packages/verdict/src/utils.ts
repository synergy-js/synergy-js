import { Err } from "./err.ts"
import { Ok } from "./ok.ts"
import type {Result, AppError, CallSite, V8ErrorConstructor} from "./types.ts"

/** Convert a non-null value to Ok, or lazily create an Err for null/undefined. */
export const fromNullable = <T, E>(
	value: T | null | undefined,
	onNull: () => E,
): Result<T, E> => {
	return value != null ? new Ok(value) : new Err(onNull())
}

/** Check whether a value has the required `AppError` code and message fields. */
export const isAppError = (err: unknown): err is AppError =>
	typeof err === "object" &&
	err !== null &&
	"code" in err &&
	typeof err.code === "string" &&
	"message" in err &&
	typeof err.message === "string"

/** Helpers for operating on collections of Results. */
export const result = {
	/**
	 * Combine a positional tuple of Results; return the first error or all values.
	 * The result value keeps the input tuple's element types and order.
	 */
	all: <const T extends readonly unknown[], E extends readonly unknown[]>(
		results: readonly [...{ [K in keyof T]: Result<T[K], E[number]> }],
	): Result<{ -readonly [K in keyof T]: T[K] }, E[number]> => {
		const values = new Array(results.length)
		
		for(let i = 0; i < results.length; i++) {
			const res = results[i]!
			if(res.isErr()) {
				return res as unknown as Result<
					{ -readonly [K in keyof T]: T[K] },
					E[number]
				>
			}
			values[i] = res.value
		}
		
		return new Ok(values as { -readonly [K in keyof T]: T[K] })
	},
}

/** Alias for `result.all`. */
export const all: <const T extends readonly unknown[], E extends readonly unknown[]>(results: readonly [...{
	[K in keyof T]: Result<T[K], E[number]>;
}
]) => Result<{
	-readonly [K in keyof T]: T[K];
}, E[number]> = result.all

/**
 * Capture the first user-land call site as `file:line:column`.
 *
 * Uses V8/Bun structured stack frames when available and returns `undefined`
 * on runtimes without `Error.captureStackTrace`.
 */
export const captureOrigin = (skipFrames = 1): string | undefined => {
	const ErrCtor = Error as unknown as V8ErrorConstructor
	if (typeof ErrCtor.captureStackTrace !== "function") {
		return undefined
	}

	const origPrepare = ErrCtor.prepareStackTrace
	const origLimit = ErrCtor.stackTraceLimit

	try {
		ErrCtor.stackTraceLimit = skipFrames + 6
		ErrCtor.prepareStackTrace = (_err, sites: CallSite[]) => {
			for (let i = skipFrames; i < sites.length; i++) {
				const file = sites[i]?.getFileName()
				if (
					!file ||
					file.includes("node_modules") ||
					file.startsWith("node:") ||
					file.startsWith("bun:")
				) {
					continue
				}
				const line = sites[i]?.getLineNumber()
				const col = sites[i]?.getColumnNumber()
				const clean = file.startsWith("file://") ? file.slice(7) : file

				return line != null && col != null ? `${clean}:${line}:${col}` : clean
			}
			return undefined
		}

		const holder = { stack: undefined as string | undefined }
		ErrCtor.captureStackTrace(holder, captureOrigin)
		return holder.stack
	} finally {
		ErrCtor.prepareStackTrace = origPrepare
		ErrCtor.stackTraceLimit = origLimit
	}
}

/** Produce a concise panic message for an arbitrary thrown or error value. */
export const formatPanicMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return error.message
	}
	if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
		const e = error as { code: unknown; message: unknown; help?: unknown }
		return e.help
			? `error[${String(e.code)}]: ${String(e.message)}\n  = help: ${String(e.help)}`
			: `error[${String(e.code)}]: ${String(e.message)}`
	}
	return String(error)
}