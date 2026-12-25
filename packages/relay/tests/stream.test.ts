import { describe, expect, it } from "@rstest/core"
import { EventEngine, EventStream } from "../src"

const flush = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const fromValues = <T>(values: T[]): EventStream<T> =>
	new EventStream<T>(async function* () {
		for (const v of values) yield v
	})

const collect = async <T>(stream: AsyncIterable<T>): Promise<T[]> => {
	const out: T[] = []
	for await (const item of stream) out.push(item)
	return out
}

describe("EventEngine.stream", () => {
	it("delivers live events and replays history when requested", async () => {
		const bus = new EventEngine()
		await bus.emit("order:created", { id: 1 })
		await bus.emit("order:shipped", { id: 2 })

		const stream = bus.stream<{ id: number }>("order:*", { replay: true })
		const iterator = stream[Symbol.asyncIterator]()
		const first = await iterator.next()
		const second = await iterator.next()

		expect(first.value?.meta.id).toBe(1)
		expect(first.value?.meta.replayed).toBe(true)
		expect(second.value?.meta.id).toBe(2)
		expect(second.value?.payload).toEqual({ id: 2 })
		await iterator.return?.()
	})

	it("does not replay history unless replay is enabled", async () => {
		const bus = new EventEngine()
		await bus.emit("ping", { n: 1 })

		const stream = bus.stream<{ n: number }>("ping")
		const iterator = stream[Symbol.asyncIterator]()
		const pending = iterator.next()
		await flush()
		await bus.emit("ping", { n: 2 })
		const result = await pending

		expect(result.value?.payload).toEqual({ n: 2 })
		await iterator.return?.()
	})

	it("closes cleanly on AbortSignal", async () => {
		const bus = new EventEngine()
		const controller = new AbortController()
		const stream = bus.stream("signal:topic", { signal: controller.signal })

		const iterator = stream[Symbol.asyncIterator]()
		const pending = iterator.next()
		await flush()
		controller.abort()
		const result = await pending

		expect(result.done).toBe(true)
		expect(bus.stats().topics).toEqual([])
	})

	it("applies maxQueueSize with drop-newest overflow strategy", async () => {
		const bus = new EventEngine()
		const controller = new AbortController()
		const stream = bus.stream<number>("burst", {
			maxQueueSize: 2,
			overflowStrategy: "drop-newest",
			signal: controller.signal,
		})

		const iterator = stream[Symbol.asyncIterator]()
		const first = iterator.next()
		await flush()
		for (const n of [1, 2, 3, 4, 5]) void bus.emit("burst", n)

		expect((await first).value?.payload).toBe(1)
		expect((await iterator.next()).value?.payload).toBe(2)
		const extra = await Promise.race([
			iterator.next().then(() => "received"),
			flush(20).then(() => "timeout"),
		])
		expect(extra).toBe("timeout")
		controller.abort()
		expect((await iterator.next()).done).toBe(true)
	})

	it("applies maxQueueSize with drop-oldest overflow strategy", async () => {
		const bus = new EventEngine()
		const controller = new AbortController()
		const stream = bus.stream<number>("burst", {
			maxQueueSize: 2,
			overflowStrategy: "drop-oldest",
			signal: controller.signal,
		})

		const iterator = stream[Symbol.asyncIterator]()
		const first = iterator.next()
		await flush()
		for (const n of [1, 2, 3, 4]) void bus.emit("burst", n)

		expect((await first).value?.payload).toBe(3)
		expect((await iterator.next()).value?.payload).toBe(4)
		controller.abort()
		expect((await iterator.next()).done).toBe(true)
	})
})

describe("EventStream operators", () => {
	it("map, filter, tap, and take compose lazily", async () => {
		const tapped: number[] = []
		const result = await collect(
			fromValues([1, 2, 3, 4, 5])
				.filter((n) => n % 2 === 0)
				.tap((n) => { tapped.push(n) })
				.map((n) => n * 10)
				.take(2),
		)

		expect(result).toEqual([20, 40])
		expect(tapped).toEqual([2, 4])
	})

	it("take(0) yields nothing", async () => {
		expect(await collect(fromValues([1, 2, 3]).take(0))).toEqual([])
	})

	it("takeUntil stops when the abort signal fires", async () => {
		const controller = new AbortController()
		const iterator = fromValues([1, 2, 3, 4])
			.takeUntil(controller.signal)
			[Symbol.asyncIterator]()

		expect((await iterator.next()).value).toBe(1)
		controller.abort()
		expect((await iterator.next()).done).toBe(true)
	})

	it("subscribe delivers values, calls onComplete, and supports unsubscribe", async () => {
		const seen: number[] = []
		let completed = false
		const controller = new AbortController()
		const sub = fromValues([1, 2, 3]).takeUntil(controller.signal).subscribe(
			(n) => { seen.push(n) },
			undefined,
			() => { completed = true },
		)
		await flush()
		expect(seen).toEqual([1, 2, 3])
		expect(completed).toBe(true)
		expect(sub.closed).toBe(true)
	})

	it("EventStream.merge combines multiple sources", async () => {
		const merged = await collect(
			EventStream.merge(
				fromValues(["a", "b"]),
				fromValues(["c"]),
			),
		)
		expect(merged.sort()).toEqual(["a", "b", "c"])
	})
})
