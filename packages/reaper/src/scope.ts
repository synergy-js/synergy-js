/**
 * LIFO Scope + scope() Runner
 * */

import { err, ok, type AppError, type Result } from "@synergy-js/verdict"
import type { CleanupFn, DeferFn, ScopeOptions } from "./types.ts"

interface CleanupEntry {
	fn: CleanupFn
	label?: string
}

export class Scope implements AsyncDisposable {
	private stack: CleanupEntry[] = []
	private disposed = false
	private readonly name?: string

	constructor(options?: ScopeOptions) {
		this.name = options?.name
	}

	/** Register a cleanup callback to run in LIFO (reverse) order on disposal. */
	defer: DeferFn = (fn, label) => {
		if (this.disposed) {
			throw new Error(`Cannot defer "${label ?? "cleanup"}" on an already disposed Scope.`)
		}
		this.stack.push({ fn, label })
	}

	/** Track an object that implements `Symbol.dispose` or `Symbol.asyncDispose`. */
	track<T extends Disposable | AsyncDisposable>(resource: T, label?: string): T {
		this.defer(async () => {
			if (Symbol.asyncDispose in resource && typeof resource[Symbol.asyncDispose] === "function") {
				await resource[Symbol.asyncDispose]()
			} else if (Symbol.dispose in resource && typeof resource[Symbol.dispose] === "function") {
				resource[Symbol.dispose]()
			}
		}, label)
		return resource
	}

	/** Execute all registered cleanups in reverse (LIFO) order, returning any cleanup errors. */
	async dispose(): Promise<Result<void, AppError>> {
		if (this.disposed) return ok(undefined)
		this.disposed = true

		const cleanupErrors: Array<{ label?: string; cause: unknown }> = []

		while (this.stack.length > 0) {
			const entry = this.stack.pop()!
			try {
				await entry.fn()
			} catch (cause) {
				cleanupErrors.push({ label: entry.label, cause })
			}
		}

		if (cleanupErrors.length > 0) {
			return err({
				code: "SCOPE_CLEANUP_ERROR",
				message: `${cleanupErrors.length} cleanup task(s) failed${this.name ? ` in scope "${this.name}"` : ""}.`,
				context: {
					scope: this.name,
					failures: cleanupErrors.map((f) => ({
						label: f.label ?? "anonymous",
						message: f.cause instanceof Error ? f.cause.message : String(f.cause),
					})),
				},
				cause: cleanupErrors[0]?.cause,
			})
		}

		return ok(undefined)
	}

	async [Symbol.asyncDispose](): Promise<void> {
		const res = await this.dispose()
		if (res.isErr()) {
			throw new AggregateError(
				[res.error.cause],
				res.error.message,
			)
		}
	}
}

/**
 * Execute an async block with a Go/Rust-style `defer` stack.
 * Guarantees LIFO cleanup whether the block succeeds, returns an `Err`, or throws,
 * returning a Verdict `Result<T, AppError>`.
 */
export const scope = async <T>(
	fn: (defer: DeferFn, ctx: Scope) => T | Promise<T>,
	options?: ScopeOptions,
): Promise<Result<T, AppError>> => {
	const ctx = new Scope(options)
	let primaryResult: Result<T, AppError>

	try {
		const value = await fn(ctx.defer, ctx)
		primaryResult = ok(value)
	} catch (cause) {
		primaryResult = err({
			code: "SCOPE_EXECUTION_ERROR",
			message: cause instanceof Error ? cause.message : String(cause),
			context: { scope: options?.name },
			cause,
		})
	}

	const cleanupResult = await ctx.dispose()

	// Preserve the primary execution error if both failed; surface cleanup error if execution succeeded
	if (primaryResult.isErr()) {
		return primaryResult
	}
	if (cleanupResult.isErr()) {
		return cleanupResult
	}

	return primaryResult
}
