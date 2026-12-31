import {
	Err,
	Ok,
	ResultAsync,
	err,
	ok,
	tryAsync,
	trySync,
	type AppError,
	type Result,
} from "@synergy-js/verdict"
import type {
	CleanupFn,
	DeferFn,
	ScopeOptions,
	SyncCleanupFn,
	SyncDeferFn,
	UnwrapScopeResult,
	UnwrapSyncScopeResult,
	CleanupEntry
} from "./types.ts"


const isResult = <T, E>(val: unknown): val is Result<T, E> =>
	val instanceof Ok || val instanceof Err

const isPromiseLike = (val: unknown): val is PromiseLike<unknown> =>
	(typeof val === "object" || typeof val === "function") &&
	val !== null &&
	typeof (val as PromiseLike<unknown>).then === "function"

const buildDropError = (
	failures: Array<{ label?: string; cause: unknown }>,
	scopeName?: string,
): AppError => ({
	code: "SCOPE_DROP_ERROR",
	message: `${failures.length} drop handler(s) failed${scopeName ? ` in scope "${scopeName}"` : ""}.`,
	context: {
		scope: scopeName,
		failures: failures.map((f) => ({
			label: f.label ?? "anonymous",
			message: f.cause instanceof Error ? f.cause.message : String(f.cause),
		})),
	},
	cause:
		failures.length === 1
			? failures[0]!.cause
			: new AggregateError(
				failures.map((f) => f.cause),
				`${failures.length} drop handler(s) failed`,
			),
	help: "ensure all deferred resources are still open and valid before scope exit",
})

/**
 * Asynchronous LIFO drop scope supporting `await using` (`Symbol.asyncDispose`).
 */
export class Scope implements AsyncDisposable {
	private readonly _stack: CleanupEntry<CleanupFn>[] = []
	private _disposed = false
	private readonly _name?: string

	constructor(options?: ScopeOptions) {
		this._name = options?.name
	}

	/** Register a cleanup callback to run in LIFO (reverse) order on drop. */
	readonly defer: DeferFn = (fn, label) => {
		if (this._disposed) {
			throw new Error(`Cannot defer "${label ?? "cleanup"}" on an already dropped Scope.`)
		}
		this._stack.push({ fn, label })
	}

	/** Take ownership of a `DropGuard`, `Disposable`, or `AsyncDisposable` in this scope. */
	own<T extends Disposable | AsyncDisposable>(resource: T, label?: string): T {
		this.defer(() => {
			if (Symbol.asyncDispose in resource && typeof resource[Symbol.asyncDispose] === "function") {
				return resource[Symbol.asyncDispose]()
			}
			if (Symbol.dispose in resource && typeof resource[Symbol.dispose] === "function") {
				resource[Symbol.dispose]()
			}
		}, label)
		return resource
	}

	/** Run all registered destructors in LIFO order. Fast-paths synchronous cleanups without extra microtasks. */
	async drop(): Promise<Result<void, AppError>> {
		if (this._disposed) {
			return ok(undefined)
		}

		this._disposed = true
		const failures: Array<{ label?: string; cause: unknown }> = []

		while (this._stack.length > 0) {
			const entry = this._stack.pop()!
			const syncStep = trySync(entry.fn)
			if (syncStep.isErr()) {
				failures.push({ label: entry.label, cause: syncStep.error.cause ?? syncStep.error })
				continue
			}

			if (isPromiseLike(syncStep.value)) {
				const asyncStep = await tryAsync(async () => {
					await syncStep.value
				})
				if (asyncStep.isErr()) {
					failures.push({ label: entry.label, cause: asyncStep.error.cause ?? asyncStep.error })
				}
			}
		}

		if (failures.length > 0) {
			return err(buildDropError(failures, this._name))
		}

		return ok(undefined)
	}

	async [Symbol.asyncDispose](): Promise<void> {
		const res = await this.drop()
		if (res.isErr()) {
			throw res.error.cause instanceof AggregateError
				? res.error.cause
				: new AggregateError([res.error.cause], res.error.message)
		}
	}
}

/**
 * Synchronous LIFO drop scope supporting `using` (`Symbol.dispose`).
 */
export class SyncScope implements Disposable {
	private readonly _stack: CleanupEntry<SyncCleanupFn>[] = []
	private _disposed = false
	private readonly _name?: string

	constructor(options?: ScopeOptions) {
		this._name = options?.name
	}

	/** Register a synchronous cleanup callback to run in LIFO order on drop. */
	readonly defer: SyncDeferFn = (fn, label) => {
		if (this._disposed) {
			throw new Error(`Cannot defer "${label ?? "cleanup"}" on an already dropped SyncScope.`)
		}
		this._stack.push({ fn, label })
	}

	/** Take ownership of a `SyncDropGuard` or `Disposable` in this scope. */
	own<T extends Disposable>(resource: T, label?: string): T {
		this.defer(() => {
			resource[Symbol.dispose]()
		}, label)
		return resource
	}

	/** Run all registered synchronous destructors in LIFO order. */
	drop(): Result<void, AppError> {
		if (this._disposed) {
			return ok(undefined)
		}

		this._disposed = true
		const failures: Array<{ label?: string; cause: unknown }> = []

		while (this._stack.length > 0) {
			const entry = this._stack.pop()!
			const step = trySync(entry.fn)
			if (step.isErr()) {
				failures.push({ label: entry.label, cause: step.error.cause ?? step.error })
			}
		}

		if (failures.length > 0) {
			return err(buildDropError(failures, this._name))
		}

		return ok(undefined)
	}

	[Symbol.dispose](): void {
		const res = this.drop()
		if (res.isErr()) {
			throw res.error.cause instanceof AggregateError
				? res.error.cause
				: new AggregateError([res.error.cause], res.error.message)
		}
	}
}

/**
 * Execute an async block with deterministic LIFO drop semantics.
 * Returns a Verdict `ResultAsync` so it can be awaited directly OR chained with `.andThen()` / `.mapErr()`.
 */
export function scope<TOut>(
	fn: (defer: DeferFn, ctx: Scope) => TOut,
	options?: ScopeOptions,
): UnwrapScopeResult<TOut> {
	const execute = async (): Promise<Result<any, any>> => {
		const ctx = new Scope(options)

		const execResult = await tryAsync(async () => {
			const raw = fn(ctx.defer, ctx)
			return raw instanceof ResultAsync ? await raw.promise : await raw
		}, "SCOPE_EXECUTION_ERROR")

		const primaryResult: Result<any, any> = execResult.isErr()
			? err({
				...execResult.error,
				context: { scope: options?.name, ...execResult.error.context },
			})
			: isResult(execResult.value)
				? execResult.value
				: ok(execResult.value)

		const dropResult = await ctx.drop()

		if (primaryResult.isErr()) {
			if (dropResult.isErr()) {
				return err({
					...primaryResult.error,
					context: {
						...primaryResult.error.context,
						suppressedDropError: dropResult.error,
					},
				})
			}
			return primaryResult
		}
		if (dropResult.isErr()) {
			return dropResult
		}

		return primaryResult
	}

	return new ResultAsync(execute()) as UnwrapScopeResult<TOut>
}

/**
 * Execute a synchronous block with deterministic LIFO drop semantics.
 */
export function syncScope<TOut>(
	fn: (defer: SyncDeferFn, ctx: SyncScope) => TOut,
	options?: ScopeOptions,
): UnwrapSyncScopeResult<TOut> {
	const ctx = new SyncScope(options)

	const execResult = trySync(() => fn(ctx.defer, ctx), "SCOPE_EXECUTION_ERROR")

	const primaryResult: Result<any, any> = execResult.isErr()
		? err({
			...execResult.error,
			context: { scope: options?.name, ...execResult.error.context },
		})
		: isResult(execResult.value)
			? execResult.value
			: ok(execResult.value)

	const dropResult = ctx.drop()

	if (primaryResult.isErr()) {
		if (dropResult.isErr()) {
			return err({
				...primaryResult.error,
				context: {
					...primaryResult.error.context,
					suppressedDropError: dropResult.error,
				},
			}) as UnwrapSyncScopeResult<TOut>
		}
		return primaryResult as UnwrapSyncScopeResult<TOut>
	}
	if (dropResult.isErr()) {
		return dropResult as UnwrapSyncScopeResult<TOut>
	}

	return primaryResult as UnwrapSyncScopeResult<TOut>
}
