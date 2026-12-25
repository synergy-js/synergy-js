import { tryAsync, trySync } from "@synergy-js/verdict"
import type { OffsetStore } from "./types.ts"

export interface StorageStoreOptions {
	key?: string
	flushIntervalMs?: number
	crossTabSync?: boolean
}

export interface AsyncKeyValueDriver {
	get(key: string): Promise<string | null>
	set(key: string, value: string): Promise<void>
	delete(key: string): Promise<void>
}

export function createMemoryOffsetStore(): OffsetStore {
	const offsets = new Map<string, number>()

	return {
		get: (group) => offsets.get(group) ?? 0,
		set: (group, offset) => {
			offsets.set(group, offset)
		},
		delete: (group) => {
			offsets.delete(group)
		},
		clear: () => {
			offsets.clear()
		},
		entries: () => Object.fromEntries(offsets.entries()),
	}
}

export function createStorageOffsetStore(
	storage: Storage,
	options: string | StorageStoreOptions = {},
): OffsetStore & { dispose(): void } {
	const normalized = typeof options === "string" ? { key: options } : options
	const { key = "relay:offsets", flushIntervalMs = 0, crossTabSync = true } = normalized
	let cache: Record<string, number> = {}
	let flushTimer: ReturnType<typeof setTimeout> | null = null

	const load = () => {
		const raw = trySync(() => storage.getItem(key))
		if (raw.isOk() && raw.unwrap() !== null) {
			const parsed = trySync(() => JSON.parse(raw.unwrap()!) as Record<string, number>)
			if (parsed.isOk() && parsed.unwrap() && typeof parsed.unwrap() === "object") {
				cache = parsed.unwrap()
			}
		}
	}

	const writeNow = () => {
		flushTimer = null
		trySync(() => storage.setItem(key, JSON.stringify(cache)))
	}

	const scheduleFlush = () => {
		if (flushIntervalMs <= 0) {
			writeNow()
			return
		}
		if (!flushTimer) {
			flushTimer = setTimeout(writeNow, flushIntervalMs)
		}
	}

	load()

	const onStorage = (e: StorageEvent) => {
		if (e.storageArea === storage && e.key === key) {
			load()
		}
	}

	if (crossTabSync && typeof window !== "undefined") {
		window.addEventListener("storage", onStorage)
	}

	return {
		get: (group) => cache[group] ?? 0,
		set: (group, offset) => {
			cache[group] = offset
			scheduleFlush()
		},
		delete: (group) => {
			delete cache[group]
			scheduleFlush()
		},
		clear: () => {
			cache = {}
			writeNow()
		},
		entries: () => ({ ...cache }),
		dispose: () => {
			if (flushTimer) clearTimeout(flushTimer)
			if (typeof window !== "undefined") {
				window.removeEventListener("storage", onStorage)
			}
		},
	}
}

export function createAsyncOffsetStore(
	driver: AsyncKeyValueDriver,
	key = "relay:offsets",
): OffsetStore {
	let cache: Record<string, number> | null = null

	const hydrate = async (): Promise<Record<string, number>> => {
		if (cache) return cache
		const res = await tryAsync(() => driver.get(key))
		if (res.isOk() && res.unwrap() !== null) {
			const parsed = trySync(() => JSON.parse(res.unwrap()!) as Record<string, number>)
			if (parsed.isOk() && parsed.unwrap() && typeof parsed.unwrap() === "object") {
				cache = parsed.unwrap()
				return cache
			}
		}
		cache = {}
		return cache
	}

	return {
		async get(group) {
			const map = await hydrate()
			return map[group] ?? 0
		},
		async set(group, offset) {
			const map = await hydrate()
			map[group] = offset
			await tryAsync(() => driver.set(key, JSON.stringify(map)))
		},
		async delete(group) {
			const map = await hydrate()
			delete map[group]
			await tryAsync(() => driver.set(key, JSON.stringify(map)))
		},
		async clear() {
			cache = {}
			await tryAsync(() => driver.delete(key))
		},
		async entries() {
			const map = await hydrate()
			return { ...map }
		},
	}
}
