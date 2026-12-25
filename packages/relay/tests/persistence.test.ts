import { describe, expect, it } from "@rstest/core"
import {
	createAsyncOffsetStore,
	createMemoryOffsetStore,
	createStorageOffsetStore,
} from "../src/persistence.ts"

describe("createMemoryOffsetStore", () => {
	it("gets, sets, deletes, clears and lists offsets", async () => {
		const store = createMemoryOffsetStore()
		expect(await store.get("g1")).toBe(0)

		await store.set("g1", 5)
		await store.set("g2", 9)
		expect(await store.get("g1")).toBe(5)
		expect(store.entries?.()).toEqual({ g1: 5, g2: 9 })

		await store.delete("g1")
		expect(await store.get("g1")).toBe(0)
		expect(store.entries?.()).toEqual({ g2: 9 })

		await store.clear?.()
		expect(store.entries?.()).toEqual({})
	})
})

describe("createStorageOffsetStore", () => {
	const createMockStorage = (initial: Record<string, string> = {}) => {
		const map = new Map<string, string>(Object.entries(initial))
		return {
			getItem: (key: string) => map.get(key) ?? null,
			setItem: (key: string, value: string) => { map.set(key, value) },
			map,
		}
	}

	it("loads existing offsets, persists writes, and supports delete", () => {
		const storage = createMockStorage({ "relay:offsets": JSON.stringify({ g1: 4 }) })
		const store = createStorageOffsetStore(storage as unknown as Storage)

		expect(store.get("g1")).toBe(4)
		store.set("g1", 7)
		store.set("g2", 11)
		expect(JSON.parse(storage.map.get("relay:offsets")!)).toEqual({ g1: 7, g2: 11 })

		store.delete("g1")
		expect(store.get("g1")).toBe(0)
		expect(JSON.parse(storage.map.get("relay:offsets")!)).toEqual({ g2: 11 })
		expect(store.entries?.()).toEqual({ g2: 11 })
		store.dispose()
	})

	it("uses a custom key and ignores malformed JSON", () => {
		const storage = createMockStorage({ "custom:key": "{not-json" })
		const store = createStorageOffsetStore(storage as unknown as Storage, "custom:key")
		expect(store.entries?.()).toEqual({})
		store.set("g", 3)
		expect(JSON.parse(storage.map.get("custom:key")!)).toEqual({ g: 3 })
		store.dispose()
	})
})

describe("createAsyncOffsetStore", () => {
	it("hydrates from an async driver and persists updates", async () => {
		const data = new Map<string, string>([["offsets", JSON.stringify({ g1: 2 })]])
		let reads = 0
		const driver = {
			async get(key: string) { reads++; return data.get(key) ?? null },
			async set(key: string, value: string) { data.set(key, value) },
			async delete(key: string) { data.delete(key) },
		}

		const store = createAsyncOffsetStore(driver, "offsets")
		expect(await store.get("g1")).toBe(2)
		expect(await store.get("g2")).toBe(0)
		expect(reads).toBe(1) // cached after first hydrate

		await store.set("g2", 8)
		expect(await store.entries?.()).toEqual({ g1: 2, g2: 8 })
		expect(JSON.parse(data.get("offsets")!)).toEqual({ g1: 2, g2: 8 })

		await store.delete("g1")
		expect(await store.get("g1")).toBe(0)
		expect(JSON.parse(data.get("offsets")!)).toEqual({ g2: 8 })

		await store.clear?.()
		expect(await store.entries?.()).toEqual({})
	})
})
