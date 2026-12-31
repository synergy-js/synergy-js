import { ok } from "@synergy-js/verdict"
import { buildCodec } from "./core.ts"
import { fail } from "./helpers.ts"
import type { Codec } from "./types.ts"

export const modifiers = {
	optional: <T>(inner: Codec<T, any>): Codec<T | undefined, true> =>
		buildCodec({
			optional: true,
			wireName: inner._wireName,
			encode: (v) => (v === undefined ? undefined : inner.encode(v)),
			toJSON: (v) => (v === undefined ? "null" : inner.toJSON(v)),
			writeBin: (w, v) => {
				if (v === undefined) w.u8(0)
				else {
					w.u8(1)
					inner._writeBin(w, v)
				}
			},
			readBin: (rd) => (rd.u8() === 0 ? undefined : inner._readBin(rd)),
			decodeAt: (raw, path) => (raw === undefined || raw === null ? ok(undefined) : inner._decodeAt(raw, path)),
		}),

	default: <T>(inner: Codec<T, any>, fallback: T | (() => T)): Codec<T, true> => {
		const getDef = typeof fallback === "function" ? (fallback as () => T) : () => fallback
		return buildCodec({
			optional: true,
			wireName: inner._wireName,
			encode: inner.encode,
			toJSON: inner.toJSON,
			writeBin: (w, v) => {
				if (v === undefined) w.u8(0)
				else {
					w.u8(1)
					inner._writeBin(w, v)
				}
			},
			readBin: (rd) => (rd.u8() === 0 ? getDef() : inner._readBin(rd)),
			decodeAt: (raw, path) => (raw === undefined || raw === null ? ok(getDef()) : inner._decodeAt(raw, path)),
		})
	},

	rename: <T, O extends boolean>(wireName: string, inner: Codec<T, O>): Codec<T, O> => ({
		...inner,
		_wireName: wireName,
	}),

	refine: <T, O extends boolean>(inner: Codec<T, O>, check: (value: T) => boolean, message: string): Codec<T, O> =>
		buildCodec({
			optional: inner._optional,
			wireName: inner._wireName,
			encode: inner.encode,
			toJSON: inner.toJSON,
			writeBin: inner._writeBin,
			readBin: inner._readBin,
			decodeAt: (raw, path) =>
				inner._decodeAt(raw, path).andThen((val) => (check(val) ? ok(val) : fail(path, message))),
		}),
}
