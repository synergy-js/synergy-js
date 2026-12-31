import {ok} from "@synergy-js/verdict"
import {buildCodec} from "./core.ts"
import {escapeJsonStr, fail} from "./helpers.ts"
import type {ArrayRules, Codec, InferShape, Shape} from "./types.ts"

export const collections = {
	array: <T>(item: Codec<T, any>, r?: ArrayRules): Codec<T[]> =>
		buildCodec({
			encode: (arr) => arr.map(item.encode),
			toJSON: (arr) => {
				if (arr.length === 0) return "[]"
				let out = `[${item.toJSON(arr[0]!)}`
				for (let i = 1; i < arr.length; i++) out += `,${item.toJSON(arr[i]!)}`
				return `${out}]`
			},
			writeBin: (w, arr) => {
				w.u32(arr.length)
				for (let i = 0; i < arr.length; i++) item._writeBin(w, arr[i]!)
			},
			readBin: (rd) => {
				const len = rd.u32()
				const out = new Array<T>(len)
				for (let i = 0; i < len; i++) out[i] = item._readBin(rd)
				return out
			},
			decodeAt: (raw, path) => {
				if (!Array.isArray(raw)) return fail(path, "expected array")
				if (r?.nonempty && raw.length === 0) return fail(path, r.message ?? "must not be empty")
				if (r?.min !== undefined && raw.length < r.min) return fail(path, r.message ?? `must contain at least ${r.min} item(s)`)
				if (r?.max !== undefined && raw.length > r.max) return fail(path, r.message ?? `must contain at most ${r.max} item(s)`)
				const out = new Array<T>(raw.length)
				for (let i = 0; i < raw.length; i++) {
					const res = item._decodeAt(raw[i], `${path}[${i}]`)
					if (res.isErr()) return res
					out[i] = res.value
				}
				return ok(out)
			},
		}),

	set: <T>(item: Codec<T, any>, r?: ArrayRules): Codec<Set<T>> =>
		buildCodec({
			encode: (set) => Array.from(set, item.encode),
			toJSON: (set) => {
				if (set.size === 0) return "[]"
				let out = "["
				let first = true
				for (const v of set) {
					out += first ? item.toJSON(v) : `,${item.toJSON(v)}`
					first = false
				}
				return `${out}]`
			},
			writeBin: (w, set) => {
				w.u32(set.size)
				for (const v of set) item._writeBin(w, v)
			},
			readBin: (rd) => {
				const len = rd.u32()
				const out = new Set<T>()
				for (let i = 0; i < len; i++) out.add(item._readBin(rd))
				return out
			},
			decodeAt: (raw, path) => {
				if (!Array.isArray(raw)) return fail(path, "expected array")
				if (r?.nonempty && raw.length === 0) return fail(path, r.message ?? "must not be empty")
				if (r?.min !== undefined && raw.length < r.min) return fail(path, r.message ?? `must contain at least ${r.min} item(s)`)
				if (r?.max !== undefined && raw.length > r.max) return fail(path, r.message ?? `must contain at most ${r.max} item(s)`)
				const out = new Set<T>()
				for (let i = 0; i < raw.length; i++) {
					const res = item._decodeAt(raw[i], `${path}[${i}]`)
					if (res.isErr()) return res
					out.add(res.value)
				}
				return ok(out)
			},
		}),

	object: <S extends Shape>(shape: S): Codec<InferShape<S>> => {
		const fields = Object.entries(shape).map(([tsKey, child]) => ({
			tsKey,
			wireKey: child._wireName ?? tsKey,
			keyPrefix: `${escapeJsonStr(child._wireName ?? tsKey)}:`,
			child,
		}))
		type Out = InferShape<S>

		return buildCodec<Out>({
			encode: (obj) => {
				const out: Record<string, unknown> = {}
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const val = (obj as Record<string, unknown>)[f.tsKey]
					if (val !== undefined) out[f.wireKey] = f.child.encode(val)
				}
				return out
			},
			toJSON: (obj) => {
				let out = "{"
				let first = true
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const val = (obj as Record<string, unknown>)[f.tsKey]
					if (val === undefined) continue
					out += first ? `${f.keyPrefix}${f.child.toJSON(val)}` : `,${f.keyPrefix}${f.child.toJSON(val)}`
					first = false
				}
				return `${out}}`
			},
			writeBin: (w, obj) => {
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					f.child._writeBin(w, (obj as Record<string, unknown>)[f.tsKey])
				}
			},
			readBin: (rd) => {
				const out: Record<string, unknown> = {}
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const val = f.child._readBin(rd)
					if (val !== undefined) out[f.tsKey] = val
				}
				return out as Out
			},
			decodeAt: (raw, path) => {
				if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(path, "expected object")
				const rec = raw as Record<string, unknown>
				const out: Record<string, unknown> = {}
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const res = f.child._decodeAt(rec[f.wireKey], path ? `${path}.${f.wireKey}` : f.wireKey)
					if (res.isErr()) return res
					if (res.value !== undefined) out[f.tsKey] = res.value
				}
				return ok(out as Out)
			},
		})
	},
}
