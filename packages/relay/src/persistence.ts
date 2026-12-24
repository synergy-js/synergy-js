import type {OffsetStore} from "./types.ts"
import {trySync, type Result, Ok, type AppError} from "@synergy-js/verdict"

export const createStorageOffsetStore = (
	storage: Pick<Storage, "getItem" | "setItem">,
	storageKey = "relay:offsets",
): Result<OffsetStore, AppError>=> {
	let cache: Record<string, number> = {}

	const raw = trySync(() => storage.getItem(storageKey))
	if (raw.isOk()) {
		cache = JSON.parse(raw.unwrap()!) as Record<string, number>
	}
	const persist = trySync(() => {
		storage.setItem(storageKey, JSON.stringify(cache))
	})

	return new Ok({
		get: (group) => cache[group],
		set: (group, offset) => {
			cache[group] = offset
			persist.unwrapOrElse(() =>{})
		},
		delete: (group) => {
			delete cache[group]
			persist.unwrapOrElse(() =>{})
		},
	})
}
