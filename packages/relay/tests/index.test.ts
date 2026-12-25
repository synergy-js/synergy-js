import { describe, expect, it } from "@rstest/core"
import {
	EventEngine,
	On,
	Retry,
	type DeadLetterEntry,
	type EmitOptions,
	type EventMeta,
} from "../src"

const flush = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe("EventEngine (Functional API)", () => {
	it("emits events to subscribed listeners and supports unsubscribe", async () => {
		const bus = new EventEngine()
		const received: string[] = []
		const off = bus.on<{ name: string }>("user:joined", (payload) => {
			received.push(payload.name)
		})
		await bus.emit("user:joined", { name: "Alice" })
		off()
		await bus.emit("user:joined", { name: "Bob" })
		expect(received).toEqual(["Alice"])
	})

	it("supports once() listeners", async () => {
		const bus = new EventEngine()
		let count = 0
		bus.once("ping", () => {
			count++
		})
		await bus.emit("ping", {})
		await bus.emit("ping", {})
		expect(count).toBe(1)
	})

	it("replays historical events with replayed metadata flag", async () => {
		const bus = new EventEngine({ historySize: 10 })
		await bus.emit("order:paid", { orderId: "ord_1" })
		await bus.emit("order:paid", { orderId: "ord_2" })
		await bus.emit("other:event", { ok: true })
		const seen: Array<{ orderId: string; replayed?: boolean; id: number }> = []

		// Subscribe AFTER events were already emitted
		bus.on<{ orderId: string }>(
			"order:paid",
			(payload, meta) => {
				seen.push({ orderId: payload.orderId, replayed: meta.replayed, id: meta.id })
			},
			{ fromBeginning: true },
		)
		await flush()
		expect(seen).toEqual([
			{ orderId: "ord_1", replayed: true, id: 1 },
			{ orderId: "ord_2", replayed: true, id: 2 },
		])
		expect(bus.replay({ event: "order:paid" }).length).toBe(2)
	})

	it("returns a StoredEvent with monotonically increasing ids and EmitOptions metadata", async () => {
		const bus = new EventEngine()
		const options: EmitOptions = {
			correlationId: "corr_1",
			causationId: "cause_1",
			replyTo: "reply:topic",
			headers: { source: "test" },
		}
		const first = await bus.emit("user:created", { id: 1 }, options)
		const second = await bus.emit("user:created", { id: 2 })

		expect(first.meta.id).toBe(1)
		expect(first.meta.event).toBe("user:created")
		expect(first.meta.timestamp).toBeTypeOf("number")
		expect(first.meta.correlationId).toBe("corr_1")
		expect(first.meta.causationId).toBe("cause_1")
		expect(first.meta.replyTo).toBe("reply:topic")
		expect(first.meta.headers).toEqual({ source: "test" })
		expect(first.payload).toEqual({ id: 1 })
		expect(second.meta.id).toBe(2)
		expect(second.meta.correlationId).toBeUndefined()
	})

	it("supports emitSerial in order", async () => {
		const bus = new EventEngine()
		const seen: string[] = []
		bus.on("*", (_, meta) => {
			seen.push(meta.event)
		})

		const results = await bus.emitSerial([
			{ topic: "step:one", payload: { n: 1 } },
			{ topic: "step:two", payload: { n: 2 } },
		])

		expect(seen).toEqual(["step:one", "step:two"])
		expect(results.map((r) => r.meta.id)).toEqual([1, 2])
	})

	it("onMany subscribes to multiple patterns and returns a single unsubscribe", async () => {
		const bus = new EventEngine()
		const seen: string[] = []
		const off = bus.onMany(["alpha:*", "beta:*"], (_, meta) => {
			seen.push(meta.event)
		})

		await bus.emit("alpha:one", 1)
		await bus.emit("beta:two", 2)
		await bus.emit("gamma:three", 3)
		off()
		await bus.emit("alpha:four", 4)

		expect(seen).toEqual(["alpha:one", "beta:two"])
	})

	it("dispatches handlers by descending priority", async () => {
		const bus = new EventEngine()
		const order: string[] = []
		bus.on("job:run", () => { order.push("low") }, { priority: 1 })
		bus.on("job:run", () => { order.push("high") }, { priority: 10 })
		bus.on("job:run", () => { order.push("default") })

		await bus.emit("job:run", {})

		expect(order).toEqual(["high", "low", "default"])
	})

	it("captures handler failures in the dead-letter queue and invokes onUnhandledError", async () => {
		const failures: DeadLetterEntry[] = []
		const bus = new EventEngine({
			onUnhandledError: (entry) => failures.push(entry),
		})
		bus.on("payment:charge", () => {
			throw new Error("gateway 503")
		})

		await bus.emit("payment:charge", { amount: 42 })

		expect(bus.getDeadLetters()).toHaveLength(1)
		expect(failures).toHaveLength(1)
		expect(failures[0]!.error).toBeInstanceOf(Error)
		expect((failures[0]!.error as Error).message).toBe("gateway 503")
		expect(failures[0]!.originalMeta.event).toBe("payment:charge")
		expect(failures[0]!.payload).toEqual({ amount: 42 })
		expect(bus.stats().deadLetterCount).toBe(1)

		bus.clearDeadLetters()
		expect(bus.getDeadLetters()).toHaveLength(0)
	})

	it("retryDeadLetters re-emits failed events and clears the queue", async () => {
		const bus = new EventEngine()
		let online = false
		const received: number[] = []
		bus.on("payment:charge", (payload: { amount: number }) => {
			if (!online) throw new Error("offline")
			received.push(payload.amount)
		})

		await bus.emit("payment:charge", { amount: 10 })
		await bus.emit("payment:charge", { amount: 20 })
		expect(bus.getDeadLetters()).toHaveLength(2)

		online = true
		await bus.retryDeadLetters()

		expect(received).toEqual([10, 20])
		expect(bus.getDeadLetters()).toHaveLength(0)
	})

	it("reports stats and supports inspect, getHistory, replay filters, clearHistory, resetOffset", async () => {
		const bus = new EventEngine()
		bus.on("order:*", () => {}, { group: "fulfillment" })
		bus.respond("user:lookup", () => ({ name: "Ada" }))

		await bus.emit("order:created", { id: 1 })
		await bus.emit("order:shipped", { id: 2 })
		await bus.emit("other:event", { id: 3 })

		const stats = bus.stats()
		expect(stats.seq).toBe(3)
		expect(stats.historyCount).toBe(3)
		expect(stats.topics).toEqual(["order:*"])
		expect(stats.responders).toEqual(["user:lookup"])
		expect(stats.offsets).toEqual({ fulfillment: 2 })
		expect(stats.deadLetterCount).toBe(0)
		expect(bus.inspect().map((e) => e.meta.id)).toEqual([1, 2, 3])
		expect(bus.getHistory()).toEqual(bus.inspect())
		expect(bus.replay({ event: "order:*", sinceId: 1, limit: 1 }).map((e) => e.meta.id)).toEqual([2])
		expect(bus.replay({ event: "order:*", limit: 0 })).toEqual([])

		await bus.resetOffset("fulfillment")
		expect(bus.stats().offsets).toEqual({})
		expect(bus.on("order:*", () => {}, { group: "fulfillment", fromBeginning: true })).toBeTypeOf("function")
		await flush()
		expect(bus.stats().offsets).toEqual({ fulfillment: 2 })

		bus.clearHistory()
		expect(bus.stats().historyCount).toBe(0)
		expect(bus.replay()).toEqual([])
	})
})

describe("@On & @Retry", () => {
	it("wires @On methods automatically on instantiation", async () => {
		const bus = new EventEngine()
		const log: string[] = []

		class AuditService {
			@On<{ action: string }>("audit:log", bus)
			record(payload: { action: string }, meta: EventMeta) {
				log.push(`#${meta.id}:${payload.action}`)
			}
		}

		new AuditService()
		const result = await bus.emit("audit:log", { action: "LOGIN" })
		expect(result.meta.event).toStrictEqual("audit:log")
		expect(log).toEqual(["#1:LOGIN"])
	})

	it("retries failing @On handlers with @Retry options", async () => {
		const bus = new EventEngine()
		let attempts = 0
		let succeeded = false
		const retryDelays: number[] = []

		class FlakyWorker {
			@On<{ task: string }>("job:run", bus)
			@Retry({
				attempts: 3,
				delayMs: 5,
				backoff: 2,
				onRetry: (_err, _attempt, nextDelayMs) => retryDelays.push(nextDelayMs),
			})
			async process(payload: { task: string }) {
				attempts++
				if (attempts < 3) {
					throw new Error(`Temporary failure on ${payload.task}`)
				}
				succeeded = true
			}
		}

		new FlakyWorker()
		await bus.emit("job:run", { task: "resize-image" })
		expect(succeeded).toBe(true)
		expect(attempts).toBe(3)
		expect(retryDelays).toEqual([5, 10])
		expect(bus.getDeadLetters()).toHaveLength(0)
	})
})
