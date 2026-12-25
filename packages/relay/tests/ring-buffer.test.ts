import { describe, expect, it } from "@rstest/core"
import { RingBuffer } from "../src/ring-buffer.ts"

describe("RingBuffer", () => {
	it("overwrites oldest entries when capacity is exceeded", () => {
		const ring = new RingBuffer<number>(3)
		ring.push(1)
		ring.push(2)
		ring.push(3)
		ring.push(4)
		expect(ring.size).toBe(3)
		expect(ring.toArray()).toEqual([2, 3, 4])
	})

	it("handles zero capacity", () => {
		const ring = new RingBuffer<string>(0)
		ring.push("ignored")
		expect(ring.size).toBe(0)
		expect(ring.toArray()).toEqual([])
	})

	it("preserves FIFO order before reaching capacity and after multiple wraps", () => {
		const ring = new RingBuffer<number>(4)
		ring.push(1)
		expect(ring.toArray()).toEqual([1])
		ring.push(2)
		ring.push(3)
		expect(ring.toArray()).toEqual([1, 2, 3])
		ring.push(4)
		ring.push(5)
		ring.push(6)
		expect(ring.toArray()).toEqual([3, 4, 5, 6])
		ring.push(7)
		ring.push(8)
		expect(ring.toArray()).toEqual([5, 6, 7, 8])
		expect(ring.size).toBe(4)
	})

	it("filters items in insertion order", () => {
		const ring = new RingBuffer<number>(5)
		for (const n of [1, 2, 3, 4, 5, 6]) ring.push(n)
		expect(ring.toArray()).toEqual([2, 3, 4, 5, 6])
		expect(ring.filter((n) => n % 2 === 0)).toEqual([2, 4, 6])
		expect(ring.filter(() => false)).toEqual([])
	})

	it("clear() empties the buffer and allows reuse", () => {
		const ring = new RingBuffer<string>(2)
		ring.push("a")
		ring.push("b")
		ring.clear()
		expect(ring.size).toBe(0)
		expect(ring.toArray()).toEqual([])
		ring.push("c")
		expect(ring.toArray()).toEqual(["c"])
	})

	it("skips undefined entries in toArray() while tracking capacity", () => {
		const ring = new RingBuffer<number | undefined>(3)
		ring.push(undefined)
		ring.push(2)
		expect(ring.size).toBe(2)
		expect(ring.toArray()).toEqual([2])
	})
})
