import { describe, expect, it } from "bun:test"
import { guard, Scope, scope } from "../src/index.ts"

describe("@synergy-js/reaper", () => {
	it("executes deferred cleanups in strict LIFO (reverse) order", async () => {
		const order: string[] = []

		const res = await scope(async (defer) => {
			defer(() => {
				order.push("first-registered")
			})
			defer(async () => {
				await Bun.sleep(5)
				order.push("second-registered")
			})
			defer(() => {
				order.push("third-registered")
			})

			order.push("body")
			return 42
		})

		expect(res.isOk()).toBe(true)
		if (res.isOk()) {
			expect(res.value).toBe(42)
		}
		expect(order).toEqual([
			"body",
			"third-registered",
			"second-registered",
			"first-registered",
		])
	})

	it("still runs all deferred cleanups when the scope body throws", async () => {
		const cleaned: string[] = []

		const res = await scope(async (defer) => {
			defer(() => {
				cleaned.push("lock")
			})
			defer(() => {
				cleaned.push("tx")
			})
			throw new Error("query failed")
		})

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("SCOPE_EXECUTION_ERROR")
			expect(res.error.message).toBe("query failed")
		}
		expect(cleaned).toEqual(["tx", "lock"])
	})

	it("surfaces cleanup failures as SCOPE_CLEANUP_ERROR when body succeeds", async () => {
		const res = await scope(
			async (defer) => {
				defer(() => {
					throw new Error("socket close timeout")
				}, "close-socket")
				return "done"
			},
			{ name: "request-scope" },
		)

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("SCOPE_CLEANUP_ERROR")
			expect(res.error.message).toContain("request-scope")
		}
	})

	it("wraps arbitrary resources in an RAII guard with idempotent release", async () => {
		let closedCount = 0
		const conn = { id: "db_1", active: true }

		const guarded = guard(conn, (c) => {
			c.active = false
			closedCount++
		})

		const res = await guarded.use((c) => {
			expect(c.active).toBe(true)
			return c.id
		})

		expect(res.isOk()).toBe(true)
		if (res.isOk()) {
			expect(res.value).toBe("db_1")
		}
		expect(conn.active).toBe(false)
		expect(closedCount).toBe(1)

		// Calling release again is a safe no-op
		await guarded.release()
		expect(closedCount).toBe(1)
	})

	it("supports native Symbol.dispose and Symbol.asyncDispose tracking on Scope", async () => {
		const events: string[] = []
		const s = new Scope()

		s.track({
			[Symbol.dispose]() {
				events.push("sync-disposed")
			},
		})

		s.track({
			async [Symbol.asyncDispose]() {
				events.push("async-disposed")
			},
		})

		const res = await s.dispose()
		expect(res.isOk()).toBe(true)
		expect(events).toEqual(["async-disposed", "sync-disposed"])
	})
})
