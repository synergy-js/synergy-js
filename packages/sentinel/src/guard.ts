import {err, ok, type AppError, type Result, trySync, tryAsync} from "@synergy-js/verdict"
import { scope, syncScope } from "./scope.ts"
import type {
	DropFn,
	SyncDropFn,
	UnwrapScopeResult,
	UnwrapSyncScopeResult,
} from "./types.ts"

const GUARD_CONSUMED_MSG = "Attempted to access a guard that was already dropped or taken."

/**
 * Rust-style async `Drop` guard (`Drop` + `ManuallyDrop::into_inner`).
 * Supports `await using` (`Symbol.asyncDispose`), `.use()`, `.take()`, and explicit `.drop()`.
 */
export class DropGuard<T> implements AsyncDisposable {
	private _value: T
	private readonly _onDrop: DropFn<T>
	private _dropped = false

	constructor(value: T, onDrop: DropFn<T>) {
		this._value = value
		this._onDrop = onDrop
	}

	/** Borrow a reference to the inner value without releasing ownership. */
	get value(): T {
		if (this._dropped) {
			throw new Error(GUARD_CONSUMED_MSG)
		}
		return this._value
	}

	/** Whether the guard has already been dropped or consumed via `.take()`. */
	get isDropped(): boolean {
		return this._dropped
	}

	/**
	 * Transfer ownership out of the guard and disarm its destructor
	 * (`ManuallyDrop::into_inner`).
	 */
	take(): T {
		if (this._dropped) {
			throw new Error(GUARD_CONSUMED_MSG)
		}
		this._dropped = true

		const val = this._value

		this._value = undefined as T

		return val
	}

	/** Execute a scoped closure with the inner value, dropping afterward. */
	use<TOut>(fn: (value: T) => TOut): UnwrapScopeResult<TOut> {
		return scope((defer) => {
			defer(() => this._runDrop())
			return fn(this.value)
		})
	}

	/** Explicitly run the destructor immediately (`std::mem::drop`). */
	drop(): Promise<Result<void, AppError>> {
		return tryAsync(async () => {
			await this._runDrop()
		}, "GUARD_DROP_ERROR").unwrap()
	}

	private _runDrop(): void | PromiseLike<unknown> {
		if (this._dropped) return
		this._dropped = true
		const val = this._value
		this._value = undefined as T
		return this._onDrop(val)
	}

	async [Symbol.asyncDispose](): Promise<void> {
		await this._runDrop()
	}
}

/**
 * Rust-style synchronous `Drop` guard (`Drop` + `ManuallyDrop::into_inner`).
 * Supports `using` (`Symbol.dispose`), `.use()`, `.take()`, and explicit `.drop()`.
 */
export class SyncDropGuard<T> implements Disposable {
	private _value: T
	private readonly _onDrop: SyncDropFn<T>
	private _dropped = false

	constructor(value: T, onDrop: SyncDropFn<T>) {
		this._value = value
		this._onDrop = onDrop
	}

	/** Borrow a reference to the inner value without releasing ownership. */
	get value(): T {
		if (this._dropped) {
			throw new Error(GUARD_CONSUMED_MSG)
		}
		return this._value
	}

	/** Whether the guard has already been dropped or consumed via `.take()`. */
	get isDropped(): boolean {
		return this._dropped
	}

	/**
	 * Transfer ownership out of the guard and disarm its destructor
	 * (`ManuallyDrop::into_inner`).
	 */
	take(): T {
		if (this._dropped) {
			throw new Error(GUARD_CONSUMED_MSG)
		}
		this._dropped = true
		const val = this._value
		this._value = undefined as T
		return val
	}

	/** Execute a synchronous scoped closure with the inner value, dropping afterward. */
	use<TOut>(fn: (value: T) => TOut): UnwrapSyncScopeResult<TOut> {
		return syncScope((defer) => {
			defer(() => this._runDrop())
			return fn(this.value)
		})
	}

	/** Explicitly run the destructor immediately (`std::mem::drop`). */
	drop(): Result<void, AppError> {
		return trySync(() => {
			this._runDrop()
		}, "GUARD_DROP_ERROR")
	}

	private _runDrop(): void {
		if (this._dropped) return
		this._dropped = true
		const val = this._value
		this._value = undefined as T
		this._onDrop(val)
	}

	[Symbol.dispose](): void {
		this._runDrop()
	}
}

/** Wrap a value with an async destructor (`DropGuard`). */
export const guard = <T>(value: T, onDrop: DropFn<T>): DropGuard<T> =>
	new DropGuard(value, onDrop)

/** Wrap a value with a synchronous destructor (`SyncDropGuard`). */
export const syncGuard = <T>(value: T, onDrop: SyncDropFn<T>): SyncDropGuard<T> =>
	new SyncDropGuard(value, onDrop)
