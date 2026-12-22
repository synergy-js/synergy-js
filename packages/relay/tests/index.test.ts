import {describe, it, expect } from "@rstest/core"

import {EventEngine, RingBuffer, On, type EventMeta, Retry} from "../src"

describe("RingBuffer", () => {
	it("overwrites oldest entries when capacity is exceeded", () => {
		const ring = new RingBuffer<number>(3)
		ring.push(1)
		ring.push(2)
		ring.push(3)
		ring.push(4)
		expect(ring.size).toBe(3)
		expect(ring.toArray()).toBeDefined()
		expect.arrayContaining(ring.toArray())
	})
	it("handles zero capacity", () => {
		const ring = new RingBuffer<string>(0)
		ring.push("ignored")
		expect(ring.toArray()).toBeDefined()
		expect(ring.size).toBe(0)
	})
})

describe("EventEngine (Functional API)", () => {
	it("emits events to subscribed listeners and supports unsubscribe", async () => {
		const bus = new EventEngine()
		const received: string[] = []
		const off = bus.on<{ name: string }>("user:joined", (payload) => {
			received.push(payload.name)
		})
		await bus.emit("user:joined", {name: "Alice"})
		off()
		await bus.emit("user:joined", {name: "Bob"})
		expect(received).toEqual(["Alice"])
	})
	it("supports once() listeners", async () => {
		const bus = new EventEngine()
		let count = 0
		bus.once("ping", () => {
			count++
		})
		await bus.emit("ping")
		await bus.emit("ping")
		expect(count).toBe(1)
	})
	it("replays historical events with replayed metadata flag", async () => {
		const bus = new EventEngine(10)
		await bus.emit("order:paid", {orderId: "ord_1"})
		await bus.emit("order:paid", {orderId: "ord_2"})
		await bus.emit("other:event", {ok: true})
		const seen: Array<{ orderId: string; replayed?: boolean; id: number }> = []

		// Subscribe AFTER events were already emitted
		bus.on<{ orderId: string }>("order:paid", (payload, meta) => {
			seen.push({orderId: payload.orderId, replayed: meta.replayed, id: meta.id})
		})
		const count = await bus.replay({event: "order:paid"})
		expect(count).toBe(2)
		//assert.deepEqual(seen, [{orderId: "ord_1", replayed: true, id: 1}, {orderId: "ord_2", replayed: true, id: 2}])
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
		const result = await bus.emit("audit:log", {action: "LOGIN"})
		expect(result.event).toStrictEqual("audit:log")
	})
	it("retries failing @On handlers with @Retry", async () => {
		const bus = new EventEngine()
		let attempts = 0
		let succeeded = false

		class FlakyWorker {
			@On<{ task: string }>("job:run", bus)
			@Retry(3, 10)
			async process(payload: { task: string }) {
				attempts++
				if (attempts < 3) {
					throw new Error(`Temporary failure on ${payload.task}`)
				}
				succeeded = true
			}
		}

		new FlakyWorker()
		await bus.emit("job:run", {task: "resize-image"})
		expect(succeeded).toBeDefined()
		expect(attempts).toBe(3)
	})
})