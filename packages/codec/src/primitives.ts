import { ok, trySync } from "@synergy-js/verdict"
import { buildCodec, ensure } from "./core.ts"
import { EMAIL_RE, UUID_RE, b64Decode, b64Encode, escapeJsonStr, fail, isValidUrl } from "./helpers.ts"
import type { Codec, NumberRules, StringRules } from "./types.ts"

export const primitives = {
	string: (r?: StringRules): Codec<string> =>
		buildCodec({
			toJSON: escapeJsonStr,
			writeBin: (w, v) => w.str(v),
			readBin: (rd) => rd.str(),
			decodeAt: (raw, path) => {
				if (typeof raw !== "string") return fail(path, "expected string")
				let v = raw
				if (r?.trim) v = v.trim()
				if (r?.lowercase) v = v.toLowerCase()
				if (r?.uppercase) v = v.toUpperCase()
				if (r?.min !== undefined && v.length < r.min) return fail(path, r.message ?? `must be at least ${r.min} characters`)
				if (r?.max !== undefined && v.length > r.max) return fail(path, r.message ?? `must be at most ${r.max} characters`)
				if (r?.email && !EMAIL_RE.test(v)) return fail(path, r.message ?? "must be a valid email address")
				if (r?.url && !isValidUrl(v)) return fail(path, r.message ?? "must be a valid URL")
				if (r?.uuid && !UUID_RE.test(v)) return fail(path, r.message ?? "must be a valid UUID")
				if (r?.pattern && !r.pattern.test(v)) return fail(path, r.message ?? `must match pattern ${r.pattern}`)
				return ok(v)
			},
		}),

	number: (r?: NumberRules): Codec<number> =>
		buildCodec({
			toJSON: (v) => (Number.isFinite(v) ? String(v) : "null"),
			writeBin: (w, v) => w.f64(v),
			readBin: (rd) => rd.f64(),
			decodeAt: (raw, path) => {
				const v = r?.coerce && typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw
				if (typeof v !== "number" || !Number.isFinite(v)) return fail(path, "expected number")
				if (r?.int && !Number.isInteger(v)) return fail(path, r.message ?? "must be an integer")
				if (r?.positive && v <= 0) return fail(path, r.message ?? "must be greater than 0")
				if (r?.nonnegative && v < 0) return fail(path, r.message ?? "must be >= 0")
				if (r?.min !== undefined && v < r.min) return fail(path, r.message ?? `must be >= ${r.min}`)
				if (r?.max !== undefined && v > r.max) return fail(path, r.message ?? `must be <= ${r.max}`)
				return ok(v)
			},
		}),

	boolean: (options?: { coerce?: boolean }): Codec<boolean> =>
		buildCodec({
			toJSON: (v) => (v ? "true" : "false"),
			writeBin: (w, v) => w.u8(v ? 1 : 0),
			readBin: (rd) => rd.u8() === 1,
			decodeAt: (raw, path) => {
				if (typeof raw === "boolean") return ok(raw)
				if (options?.coerce) {
					if (raw === "true" || raw === "1") return ok(true)
					if (raw === "false" || raw === "0") return ok(false)
				}
				return fail(path, "expected boolean")
			},
		}),

	bigint: (): Codec<bigint> =>
		buildCodec({
			encode: (v) => v.toString(),
			toJSON: (v) => `"${v.toString()}"`,
			writeBin: (w, v) => w.i64(v),
			readBin: (rd) => rd.i64(),
			decodeAt: (raw, path) =>
				typeof raw === "bigint"
					? ok(raw)
					: ensure(typeof raw === "string" || typeof raw === "number", raw as string | number, path, "expected bigint")
						.andThen((v) => trySync(() => BigInt(v)).orElse(() => fail(path, "expected bigint"))),
		}),

	date: (): Codec<Date> =>
		buildCodec({
			encode: (v) => v.toISOString(),
			toJSON: (v) => `"${v.toISOString()}"`,
			writeBin: (w, v) => w.f64(v.getTime()),
			readBin: (rd) => new Date(rd.f64()),
			decodeAt: (raw, path) => {
				const d = raw instanceof Date ? raw : typeof raw === "string" || typeof raw === "number" ? new Date(raw) : null
				return ensure(d !== null && !Number.isNaN(d.getTime()), d!, path, "expected ISO date")
			},
		}),

	bytes: (): Codec<Uint8Array> =>
		buildCodec({
			encode: b64Encode,
			toJSON: (v) => `"${b64Encode(v)}"`,
			writeBin: (w, v) => w.bytes(v),
			readBin: (rd) => rd.bytes(),
			decodeAt: (raw, path) =>
				raw instanceof Uint8Array
					? ok(raw)
					: ensure(typeof raw === "string", raw as string, path, "expected base64 bytes")
						.andThen((str) => trySync(() => b64Decode(str)).orElse(() => fail(path, "expected base64 bytes"))),
		}),

	literal: <const T extends string | number | boolean>(value: T): Codec<T> => {
		const litJson = JSON.stringify(value)
		const msg = `expected ${litJson}`
		return buildCodec({
			toJSON: () => litJson,
			writeBin: () => {},
			readBin: () => value,
			decodeAt: (raw, path) => ensure(raw === value, value, path, msg),
		})
	},

	enum: <const T extends readonly [string, ...string[]]>(values: T): Codec<T[number]> => {
		const allowed = new Set<string>(values)
		const indexOf = new Map(values.map((v, i) => [v, i]))
		const msg = `expected one of: ${values.join(", ")}`
		return buildCodec({
			toJSON: escapeJsonStr,
			writeBin: (w, v) => w.u8(indexOf.get(v)!),
			readBin: (rd) => {
				const idx = rd.u8()
				if (idx >= values.length) throw new Error(`Invalid enum index: ${idx}`)
				return values[idx]!
			},
			decodeAt: (raw, path) => ensure(typeof raw === "string" && allowed.has(raw), raw as T[number], path, msg),
		})
	},
}
