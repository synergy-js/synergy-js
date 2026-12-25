import { describe, expect, it } from "@rstest/core"
import { Debounce, EventEngine, Once, On, Respond, Retry, Throttle } from "../src"

const flush = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe("@On / @Once decorators", () => {
	it("@On supports OnOptions (engine, group, fromBeginning, priority)", async () => {
		const bus = new EventEngine()
		await bus.emit("audit:log", { action: "BOOT" })
		const order: string[] = []

		class AuditService {
			@On<{ action: string }>("audit:log", {
				engine: bus,
				fromBeginning: true,
				group: "audit-group",
				priority: 5,
			})
			record(payload: { action: string }, meta: { id: number; replayed?: boolean }) {
				order.push(`${meta.id}:${payload.action}:${Boolean(meta.replayed)}`)
			}
		}

		new AuditService()
		await flush()
		await bus.emit("audit:log", { action: "LOGIN" })

		expect(order).toEqual(["1:BOOT:true", "2:LOGIN:false"])
		expect(bus.stats().offsets).toEqual({ "audit-group": 2 })
	})

	it("@Once fires only on the first matching event", async () => {
		const bus = new EventEngine()
		const seen: string[] = []

		class OneShot {
			@Once<{ value: string }>("once:event", bus)
			handle(payload: { value: string }) {
				seen.push(payload.value)
			}
		}

		new OneShot()
		await bus.emit("once:event", { value: "first" })
		await bus.emit("once:event", { value: "second" })

		expect(seen).toEqual(["first"])
	})
})

describe("@Debounce / @Throttle decorators", () => {
	it("@Debounce invokes only the last call within the wait window", async () => {
		const calls: string[] = []
		class Search {
			@Debounce(20)
			run(query: string) {
				calls.push(query)
			}
		}

		const search = new Search()
		search.run("c")
		search.run("ch")
		search.run("chr")
		await flush(35)
		expect(calls).toEqual(["chr"])

		search.run("relay")
		await flush(35)
		expect(calls).toEqual(["chr", "relay"])
	})

	it("@Throttle suppresses calls inside the cooldown window", async () => {
		const calls: number[] = []
		class Ticker {
			@Throttle(25)
			tick(n: number) {
				calls.push(n)
			}
		}

		const ticker = new Ticker()
		ticker.tick(1)
		ticker.tick(2)
		ticker.tick(3)
		await flush(30)
		ticker.tick(4)

		expect(calls).toEqual([1, 4])
	})
})

describe("@Retry decorator", () => {
	it("retries with exponential backoff and reports via onRetry", async () => {
		let attempts = 0
		const delays: string[] = []

		class Worker {
			@Retry({
				attempts: 3,
				delayMs: 5,
				backoff: 2,
				onRetry: (_err, attempt, nextDelayMs) => delays.push(`${attempt}:${nextDelayMs}`),
			})
			async run() {
				attempts++
				if (attempts < 3) throw new Error("transient")
				return "ok"
			}
		}

		expect(await new Worker().run()).toBe("ok")
		expect(attempts).toBe(3)
		expect(delays).toEqual(["1:5", "2:10"])
	})

	it("stops early when retryIf returns false", async () => {
		let attempts = 0
		const seen: number[] = []

		class Worker {
			@Retry({
				attempts: 5,
				delayMs: 1,
				retryIf: (_err, attempt) => {
					seen.push(attempt)
					return attempt < 2
				},
			})
			async run() {
				attempts++
				throw new Error("fatal")
			}
		}

		await expect(new Worker().run()).rejects.toThrow("fatal")
		expect(attempts).toBe(2)
		expect(seen).toEqual([1, 2])
	})

	it("throws the final error after exhausting attempts", async () => {
		let attempts = 0
		class Worker {
			@Retry({ attempts: 2, delayMs: 1 })
			async run() {
				attempts++
				throw new Error("still broken")
			}
		}

		await expect(new Worker().run()).rejects.toThrow("still broken")
		expect(attempts).toBe(3)
	})
})

describe("@Respond decorator", () => {
	it("registers an RPC responder on the provided engine", async () => {
		const bus = new EventEngine()
		class Calculator {
			@Respond<{ a: number; b: number }, number>("math:add", bus)
			add(payload: { a: number; b: number }) {
				return payload.a + payload.b
			}
		}

		new Calculator()
		const res = await bus.request<{ a: number; b: number }, number>("math:add", { a: 2, b: 3 })
		expect(res.isOk()).toBe(true)
		expect(res.isOk() ? res.unwrap() : null).toBe(5)
	})
})
