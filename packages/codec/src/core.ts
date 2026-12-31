import { ok, trySync, type AppError, type Result } from "@synergy-js/verdict"
import { ByteReader, ByteWriter } from "./binary.ts"
import { fail } from "./helpers.ts"
import type { Codec } from "./types.ts"

const scratch = new ByteWriter()

export interface CodecSpec<T, O extends boolean = false> {
	optional?: O
	wireName?: string
	decodeAt: (raw: unknown, path: string) => Result<T, AppError>
	encode?: (val: T) => unknown
	toJSON?: (val: T) => string
	writeBin: (w: ByteWriter, val: T) => void
	readBin: (r: ByteReader) => T
	isArray?: boolean
}

export const buildCodec = <T, O extends boolean = false>(spec: CodecSpec<T, O>): Codec<T, O> => {
	const encode = spec.encode ?? ((v: T) => v)
	const toJSON = spec.toJSON ?? ((v: T) => JSON.stringify(encode(v)))
	const decode = (raw: unknown) => spec.decodeAt(raw, "")

	return {
		_optional: (spec.optional ?? false) as O,
		_isArray: spec.isArray,
		_wireName: spec.wireName,
		_writeBin: spec.writeBin,
		_readBin: spec.readBin,
		_decodeAt: spec.decodeAt,

		"~standard": {
			version: 1,
			vendor: "@synergy-js/codec",
			validate: (value) => {
				const res = decode(value)
				if (res.isOk()) return { value: res.value }
				const issues = (res.error.context?.issues as Array<{ path: string[]; message: string }>) ?? [
					{ path: [], message: res.error.message },
				]
				return { issues }
			},
		},

		encode,
		decode,
		safeParse: decode,
		toJSON,
		fromJSON: (json) => trySync(() => JSON.parse(json), "INVALID_JSON").andThen(decode),
		toBinary: (value) => {
			scratch.reset()
			spec.writeBin(scratch, value)
			return scratch.finish()
		},
		fromBinary: (bytes) => trySync(() => spec.readBin(new ByteReader(bytes)), "BINARY_DECODE_ERROR"),
	}
}

export const ensure = <T>(cond: boolean, val: T, path: string, msg: string): Result<T, AppError> =>
	cond ? ok(val) : fail(path, msg)
