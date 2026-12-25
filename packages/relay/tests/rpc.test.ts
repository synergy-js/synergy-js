import { describe, expect, it } from "@rstest/core"
import { EventEngine, Respond, type EventMeta } from "../src"

describe("RPC (respond / request)", () => {
	it("returns an Ok Result with the responder's return value and meta", async () => {
		const bus = new EventEngine()
		let seenMeta: EventMeta | undefined
		const off = bus.respond<{ id: string }, { id: string; name: string }>(
			"user:lookup",
			(payload, meta) => {
				seenMeta = meta
				return { id: payload.id, name: "Ada" }
			},
		)

		const res = await bus.request<{ id: string }, { id: string; name: string }>(
			"user:lookup",
			{ id: "u_1" },
			{ correlationId: "corr_9", headers: { trace: "abc" } },
		)

		expect(res.isOk()).toBe(true)
		expect(res.isOk() ? res.unwrap() : null).toEqual({ id: "u_1", name: "Ada" })
		expect(seenMeta?.event).toBe("user:lookup")
		expect(seenMeta?.correlationId).toBe("corr_9")
		expect(seenMeta?.headers).toEqual({ trace: "abc" })
		expect(seenMeta?.id).toBe(1)
		expect(bus.stats().responders).toEqual(["user:lookup"])
		expect(bus.stats().seq).toBe(1)

		off()
		expect(bus.stats().responders).toEqual([])
	})

	it("returns an Err Result when no responder is registered", async () => {
		const bus = new EventEngine()
		const res = await bus.request("missing:topic", {})

		expect(res.isErr()).toBe(true)
		expect(res.isErr() ? res.error.message : "").toContain("No responder registered")
	})

	it("returns an Err Result when a responder throws", async () => {
		const bus = new EventEngine()
		bus.respond("failing:rpc", () => {
			throw new Error("db unavailable")
		})

		const res = await bus.request("failing:rpc", {})
		expect(res.isErr()).toBe(true)
		expect(res.isErr() ? res.error.message : "").toBe("db unavailable")
	})

	it("times out slow responders and clears the timer", async () => {
		const bus = new EventEngine({ requestTimeoutMs: 25 })
		bus.respond("slow:rpc", async () => {
			await new Promise((r) => setTimeout(r, 100))
			return "too late"
		})

		const res = await bus.request("slow:rpc", {}, { timeoutMs: 15 })
		expect(res.isErr()).toBe(true)
		expect(res.isErr() ? res.error.message : "").toContain("timed out after 15ms")
	})

	it("supports @Respond decorator bound to a custom engine", async () => {
		const bus = new EventEngine()
		class UserService {
			@Respond<{ id: number }, string>("user:name", bus)
			getName(payload: { id: number }) {
				return `user-${payload.id}`
			}
		}
		new UserService()

		const res = await bus.request<{ id: number }, string>("user:name", { id: 7 })
		expect(res.isOk()).toBe(true)
		expect(res.isOk() ? res.unwrap() : null).toBe("user-7")
	})
})
