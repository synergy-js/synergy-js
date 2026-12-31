import { describe, expect, test } from "bun:test"
import { err, ok, tryAsync, type AppError } from "@synergy-js/verdict"
import {
	DropGuard,
	Scope,
	SyncDropGuard,
	SyncScope,
	guard,
	scope,
	syncGuard,
	syncScope,
} from "../src"

describe("@synergy-js/sentinel", () => {
	describe("DropGuard & guard()", () => {
		test("drops resource automatically via `await using`", async () => {
			const events: string[] = []
			{
					await using conn = guard({ id: 1 }, async (c) => {
						events.push(`drop:${c.id}`)
					})
				expect(conn.value.id).toBe(1)
				expect(conn.isDropped).toBe(false)
				events.push("use")
			}
			expect(events).toEqual(["use", "drop:1"])
		})

		test("drops resource even when block throws", async () => {
			let dropped = false
			await expect(async () => {
					await using res = guard("handle", async () => {
						dropped = true
					})
				expect(res.value).toBe("handle")
				throw new Error("boom")
			}).toThrow("boom")

			expect(dropped).toBe(true)
		})

		test("take() transfers ownership and disarms destructor", async () => {
			let dropped = false
			let taken: { token: string }

			{
					await using g = guard({ token: "abc" }, async () => {
						dropped = true
					})
				taken = g.take()
				expect(g.isDropped).toBe(true)
				expect(() => g.value).toThrow(/already dropped or taken/)
				expect(() => g.take()).toThrow(/already dropped or taken/)
			}

			expect(taken!.token).toBe("abc")
			expect(dropped).toBe(false)
		})

		test("use() runs scoped closure, unwraps ResultAsync, and drops afterward", async () => {
			const order: string[] = []
			const g = guard("db", async () => {
				order.push("dropped")
			})

			const res = await g
				.use((val) => {
					order.push(`using:${val}`)
					return tryAsync(async () => 42)
				})
				.map((n) => n * 2)

			expect(res.isOk()).toBe(true)
			expect(res.unwrap()).toBe(84)
			expect(order).toEqual(["using:db", "dropped"])
			expect(g.isDropped).toBe(true)
		})

		test("drop() is idempotent and catches destructor errors as AppError", async () => {
			let calls = 0
			const failingGuard = guard("x", async () => {
				calls++
				throw new Error("close failed")
			})

			const first = await failingGuard.drop()
			expect(first.isErr()).toBe(true)
			if (first.isErr()) {
				expect(first.error.code).toBe("GUARD_DROP_ERROR")
				expect(first.error.message).toBe("close failed")
			}

			// Second drop is a no-op
			const second = await failingGuard.drop()
			expect(second.isOk()).toBe(true)
			expect(calls).toBe(1)
		})
	})

	describe("SyncDropGuard & syncGuard()", () => {
		test("drops synchronously via `using` and supports take()", () => {
			const log: string[] = []
			{
				using a = syncGuard("A", (v) => log.push(`drop:${v}`))
				using b = syncGuard("B", (v) => log.push(`drop:${v}`))
				expect(a.value).toBe("A")
				const stolen = b.take()
				expect(stolen).toBe("B")
			}
			// Only A should drop; B was taken
			expect(log).toEqual(["drop:A"])
		})

		test("use() unwraps inner Result synchronously and drops resource", () => {
			let closed = false
			const g = syncGuard(10, () => {
				closed = true
			})

			const failure = g.use((v) =>
				v > 5 ? err({ code: "TOO_BIG", message: "value > 5" }) : ok(v),
			)

			expect(failure.isErr()).toBe(true)
			if (failure.isErr()) {
				//@ts-ignore
				expect(failure?.error.code).toBe("TOO_BIG")
			}
			expect(closed).toBe(true)
		})
	})

	describe("Scope & scope()", () => {
		test("executes defer callbacks and owned guards in strict LIFO order", async () => {
			const order: string[] = []

			const result = await scope(async (defer, ctx) => {
				defer(() => {
					order.push("first-deferred")
				}, "first")

				const g = ctx.own(
					guard("second", async () => {
						order.push("second-owned-guard")
					}),
					"guard",
				)

				defer(async () => {
					order.push("third-deferred")
				}, "third")

				return g.value.toUpperCase()
			})

			expect(result.isOk()).toBe(true)
			expect(result.unwrap()).toBe("SECOND")
			expect(order).toEqual(["third-deferred", "second-owned-guard", "first-deferred"])
		})

		test("flattens inner Err and preserves primary error when cleanup also fails", async () => {
			const domainErr: AppError = { code: "AUTH_DENIED", message: "Nope" }

			const res = await scope(
				async (defer) => {
					defer(() => {
						throw new Error("cleanup exploded")
					}, "bad-cleanup")
					return err(domainErr)
				},
				{ name: "auth-scope" },
			)

			expect(res.isErr()).toBe(true)
			if (res.isErr()) {
				// Primary Err wins over cleanup error
				expect(res.error.code).toBe("AUTH_DENIED")
			}
		})

		test("surfaces SCOPE_DROP_ERROR with AggregateError when primary succeeds but multiple cleanups fail", async () => {
			const res = await scope(
				async (defer) => {
					defer(() => {
						throw new Error("fail-1")
					}, "step-1")
					defer(async () => {
						throw new Error("fail-2")
					}, "step-2")
					return "done"
				},
				{ name: "tx-scope" },
			)

			expect(res.isErr()).toBe(true)
			if (res.isErr()) {
				expect(res.error.code).toBe("SCOPE_DROP_ERROR")
				expect(res.error.message).toContain(`in scope "tx-scope"`)
				expect(res.error.cause).toBeInstanceOf(AggregateError)
				const agg = res.error.cause as AggregateError
				// LIFO order: step-2 ran before step-1
				expect(agg.errors.map((e: Error) => e.message)).toEqual(["fail-2", "fail-1"])
			}
		})

		test("preserves thrown AppError instances directly", async () => {
			const custom: AppError = { code: "RATE_LIMITED", message: "Slow down", status: 429 }
			const res = await scope(async () => {
				throw custom
			})

			expect(res.isErr()).toBe(true)
			if (res.isErr()) {
				expect(res.error).toEqual(custom)
			}
		})

		test("rejects defer() calls after scope is already dropped", async () => {
			const s = new Scope()
			await s.drop()
			expect(() => s.defer(() => {})).toThrow(/already dropped/)
		})
	})

	describe("SyncScope & syncScope()", () => {
		test("runs synchronous LIFO cleanup and supports `using`", () => {
			const trace: number[] = []
			{
				using s = new SyncScope()
				s.defer(() => trace.push(1))
				s.own(syncGuard(2, (n) => trace.push(n)))
				s.defer(() => trace.push(3))
			}
			expect(trace).toEqual([3, 2, 1])
		})

		test("syncScope() returns Result and unwraps inner Result", () => {
			const res = syncScope((defer) => {
				let cleaned = false
				defer(() => {
					cleaned = true
				})
				return ok("sync-ok")
			})
			expect(res.isOk()).toBe(true)
			expect(res.unwrap()).toBe("sync-ok")
		})
	})
})
