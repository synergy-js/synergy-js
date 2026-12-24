import { scope } from "./scope.ts"
import type { CleanupFn, ManagedResource } from "./types.ts"

/**
 * Wraps any value + cleanup function in a Rust-style RAII guard.
 * Supports both `.use(fn)` scoped execution and native `await using` (`Symbol.asyncDispose`).
 */
export const guard = <T>(value: T, cleanup: (value: T) => void | Promise<unknown>): ManagedResource<T> => {
	let released = false

	const release: CleanupFn = async () => {
		if (released) return
		released = true
		await cleanup(value)
	}

	return {
		value,
		use: (fn) =>
			scope(async (defer) => {
				defer(release)
				return await fn(value)
			}),
		release: async () => {
			await release()
		},
		async [Symbol.asyncDispose]() {
			await release()
		},
	}
}
