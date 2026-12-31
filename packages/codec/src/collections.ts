import {type AppError, ok, type Result} from "@synergy-js/verdict"
import {buildCodec} from "./core.ts"
import {escapeJsonStr, fail} from "./helpers.ts"
import type {ArrayRules, Codec, Infer, InferShape, Shape} from "./types.ts"

export const collections = {
	array: <T>(item: Codec<T, any>, r?: ArrayRules): Codec<T[]> =>
		buildCodec({
			isArray: true,
			encode: (arr) => arr.map(item.encode),
			toJSON: (arr) => {
				if (arr.length === 0) {
					return "[]"
				}
				let out = `[${item.toJSON(arr[0]!)}`
				for (let i = 1; i < arr.length; i++) {
					out += `,${item.toJSON(arr[i]!)}`
				}
				return `${out}]`
			},
			writeBin: (w, arr) => {
				w.u32(arr.length)
				for (let i = 0; i < arr.length; i++) {
					item._writeBin(w, arr[i]!)
				}
			},
			readBin: (rd) => {
				const len = rd.u32()
				const out = new Array<T>(len)
				for (let i = 0; i < len; i++) {
					out[i] = item._readBin(rd)
				}
				return out
			},
			decodeAt: (raw, path) => {
				if (!Array.isArray(raw)) {
					return fail(path, "expected array")
				}
				if (r?.nonempty && raw.length === 0) {
					return fail(path, r.message ?? "must not be empty")
				}
				if (r?.min !== undefined && raw.length < r.min) {
					return fail(path, r.message ?? `must contain at least ${r.min} item(s)`)
				}
				if (r?.max !== undefined && raw.length > r.max) {
					return fail(path, r.message ?? `must contain at most ${r.max} item(s)`)
				}
				const out = new Array<T>(raw.length)

				for (let i = 0; i < raw.length; i++) {
					const res = item._decodeAt(raw[i], `${path}[${i}]`)
					if (res.isErr()) {
						return res
					}
					out[i] = res.value
				}
				return ok(out)
			},
		}),

	set: <T>(item: Codec<T, any>, r?: ArrayRules): Codec<Set<T>> =>
		buildCodec({
			isArray: true,
			encode: (set) => Array.from(set, item.encode),
			toJSON: (set) => {
				if (set.size === 0) {
					return "[]"
				}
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
				for (const v of set) {
					item._writeBin(w, v)
				}
			},
			readBin: (rd) => {
				const len = rd.u32()
				const out = new Set<T>()
				for (let i = 0; i < len; i++) {
					out.add(item._readBin(rd))
				}
				return out
			},
			decodeAt: (raw, path) => {
				if (!Array.isArray(raw)) {
					return fail(path, "expected array")
				}
				if (r?.nonempty && raw.length === 0) {
					return fail(path, r.message ?? "must not be empty")
				}
				if (r?.min !== undefined && raw.length < r.min) {
					return fail(path, r.message ?? `must contain at least ${r.min} item(s)`)
				}
				if (r?.max !== undefined && raw.length > r.max) {
					return fail(path, r.message ?? `must contain at most ${r.max} item(s)`)
				}
				const out = new Set<T>()

				for (let i = 0; i < raw.length; i++) {
					const res = item._decodeAt(raw[i], `${path}[${i}]`)
					if (res.isErr()) {
						return res
					}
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
					if (val !== undefined) {
						out[f.wireKey] = f.child.encode(val)
					}
				}
				return out
			},
			toJSON: (obj) => {
				let out = "{"
				let first = true
				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const val = (obj as Record<string, unknown>)[f.tsKey]
					if (val === undefined) {
						continue
					}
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
					if (val !== undefined) {
						out[f.tsKey] = val
					}
				}
				return out as Out
			},
			decodeAt: (raw, path) => {
				if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
					return fail(path, "expected object")
				}
				const rec = raw as Record<string, unknown>
				const out: Record<string, unknown> = {}

				for (let i = 0; i < fields.length; i++) {
					const f = fields[i]!
					const res = f.child._decodeAt(rec[f.wireKey], path ? `${path}.${f.wireKey}` : f.wireKey)
					if (res.isErr()) {
						return res
					}
					if (res.value !== undefined) {
						out[f.tsKey] = res.value
					}
				}
				return ok(out as Out)
			},
		})
	},
	/**
	 * O(1) lookup discriminated union by tag property (e.g. `s.discriminatedUnion("tag", { ok: ..., err: ... })`).
	 * Supports JSON, binary wire tags (`u8` variant index), and zero-cost `toJSON`.
	 */
	discriminatedUnion: <TDisc extends string, TVariants extends Record<string, Codec<Record<string, any>, any>>>(
		discriminant: TDisc,
		variants: TVariants,
	): Codec<Infer<TVariants[keyof TVariants]>> => {
		type UnionOut = Infer<TVariants[keyof TVariants]>
		const keys = Object.keys(variants)
		const tagToIndex = new Map<string, number>(keys.map((k, i) => [k, i]))
		const expectedMsg = `expected ${discriminant} to be one of: ${keys.join(", ")}`

		const resolveBranch = (val: UnionOut): { idx: number; codec: Codec<any, any> } => {
			const tag = String((val as Record<string, unknown>)[discriminant])
			const idx = tagToIndex.get(tag)
			if (idx === undefined) {
				throw new Error(`Invalid union variant "${tag}" for discriminant "${discriminant}"`)
			}
			return { idx, codec: variants[tag]! }
		}

		return buildCodec<UnionOut>({
			encode: (val) => resolveBranch(val).codec.encode(val),
			toJSON: (val) => resolveBranch(val).codec.toJSON(val),
			writeBin: (w, val) => {
				const { idx, codec } = resolveBranch(val)
				w.u8(idx)
				codec._writeBin(w, val)
			},
			readBin: (rd) => {
				const idx = rd.u8()
				const key = keys[idx]
				if (!key) throw new Error(`Invalid union variant index: ${idx}`)
				return variants[key]!._readBin(rd) as UnionOut
			},
			decodeAt: (raw, path) => {
				if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
					return fail(path, "expected object")
				}
				const tag = (raw as Record<string, unknown>)[discriminant]

				if (typeof tag !== "string" || !tagToIndex.has(tag)) {
					return fail(path ? `${path}.${discriminant}` : discriminant, expectedMsg)
				}
				return variants[tag]!._decodeAt(raw, path) as Result<UnionOut, AppError>
			},
		})
	},
	/**
	 * General ordered union (`s.union([s.string(), s.number()])`).
	 */
	union: <const TOptions extends readonly [Codec<any, any>, ...Codec<any, any>[]]>(
		options: TOptions,
	): Codec<Infer<TOptions[number]>> => {
		type UnionOut = Infer<TOptions[number]>

		const matchOption = (val: UnionOut): { idx: number; codec: Codec<any, any> } => {
			for (let i = 0; i < options.length; i++) {
				const codec = options[i]!
				if (codec.decode(val).isOk()) {
					return { idx: i, codec }
				}
			}
			throw new Error("Value did not match any union variant")
		}

		return buildCodec<UnionOut>({
			encode: (val) => matchOption(val).codec.encode(val),
			toJSON: (val) => matchOption(val).codec.toJSON(val),
			writeBin: (w, val) => {
				const { idx, codec } = matchOption(val)
				w.u8(idx)
				codec._writeBin(w, val)
			},
			readBin: (rd) => {
				const idx = rd.u8()
				const codec = options[idx]
				if (!codec) throw new Error(`Invalid union variant index: ${idx}`)
				return codec._readBin(rd) as UnionOut
			},
			decodeAt: (raw, path) => {
				for (let i = 0; i < options.length; i++) {
					const res = options[i]!._decodeAt(raw, path)
					if (res.isOk()) return res
				}
				return fail(path, "value did not match any union variant")
			},
		})
	},
}
