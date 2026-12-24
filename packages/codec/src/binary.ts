import {type AppError, err, ok, type Result} from "@synergy-js/verdict"
import type {Schema} from "./types.ts"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class ByteWriter {
	public buf: Uint8Array<ArrayBuffer> = new Uint8Array(256)
	public view: DataView<ArrayBuffer> = new DataView(this.buf.buffer)
	public offset = 0

	ensure(bytes: number) {
		if (this.offset + bytes <= this.buf.length) {
			return
		}
		let nextSize = this.buf.length * 2
		while (nextSize < this.offset + bytes) {
			nextSize *= 2
		}
		const next = new Uint8Array(nextSize)

		for (let i = 0; i < this.offset; i++) {
			next[i] = this.buf[i]!
		}
		this.buf = next
		this.view = new DataView(this.buf.buffer)
	}

	u8(v: number) {
		this.ensure(1)
		this.buf[this.offset++] = v
	}

	u32(v: number) {
		this.ensure(4)
		this.view.setUint32(this.offset, v, true)
		this.offset += 4
	}

	f64(v: number) {
		this.ensure(8)
		this.view.setFloat64(this.offset, v, true)
		this.offset += 8
	}

	i64(v: bigint) {
		this.ensure(8)
		this.view.setBigInt64(this.offset, v, true)
		this.offset += 8
	}

	str(v: string) {
		const encoded = encoder.encode(v)
		this.u32(encoded.length)
		this.ensure(encoded.length)
		for (let i = 0; i < encoded.length; i++) {
			this.buf[this.offset + i] = encoded[i]!
		}
		this.offset += encoded.length
	}

	bytes(v: Uint8Array) {
		this.u32(v.length)
		this.ensure(v.length)
		for (let i = 0; i < v.length; i++) {
			this.buf[this.offset + i] = v[i]!
		}
		this.offset += v.length
	}

	finish(): Uint8Array {
		return this.buf.slice(0, this.offset)
	}
}

export class ByteReader {
	private view: DataView
	private offset = 0
	private buf: Uint8Array

	constructor(buf: Uint8Array) {
		this.buf = buf
		this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
	}

	u8(): number {
		if (this.offset + 1 > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		return this.buf[this.offset++]!
	}

	u32(): number {
		if (this.offset + 4 > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		const v = this.view.getUint32(this.offset, true)
		this.offset += 4
		return v
	}

	f64(): number {
		if (this.offset + 8 > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		const v = this.view.getFloat64(this.offset, true)
		this.offset += 8
		return v
	}

	i64(): bigint {
		if (this.offset + 8 > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		const v = this.view.getBigInt64(this.offset, true)
		this.offset += 8
		return v
	}

	str(): string {
		const len = this.u32()
		if (this.offset + len > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		const slice = this.buf.subarray(this.offset, this.offset + len)
		this.offset += len
		return decoder.decode(slice)
	}

	bytes(): Uint8Array {
		const len = this.u32()
		if (this.offset + len > this.buf.length) {
			throw new Error("Unexpected EOF")
		}
		const slice = this.buf.slice(this.offset, this.offset + len)
		this.offset += len
		return slice
	}
}

export const compileBinary = <T>(schema: Schema<T>): {
	toBinary: (value: T) => Uint8Array
	fromBinary: (bytes: Uint8Array) => Result<T, AppError>
} => {
	const defaults: Array<() => unknown> = []
	let varSeq = 0
	const nextVar = (prefix: string) => `${prefix}_${varSeq++}`

	const genWrite = (s: Schema<any>, srcExpr: string): string => {
		const n = s._node
		let inner = ""

		switch (n.kind) {
			case "string":
			case "enum":
				inner = `w.str(${srcExpr});`
				break
			case "number":
				inner = `w.f64(${srcExpr});`
				break
			case "boolean":
				inner = `w.u8(${srcExpr} ? 1 : 0);`
				break
			case "bigint":
				inner = `w.i64(${srcExpr});`
				break
			case "date":
				inner = `w.f64(${srcExpr}.getTime());`
				break
			case "bytes":
				inner = `w.bytes(${srcExpr});`
				break
			case "literal":
				inner = ""
				break
			case "array": {
				const idx = nextVar("i")
				inner = `
					w.u32(${srcExpr}.length);
					for (let ${idx} = 0; ${idx} < ${srcExpr}.length; ${idx}++) {
						${genWrite(n.item, `${srcExpr}[${idx}]`)}
					}
				`
				break
			}
			case "set": {
				const item = nextVar("item")
				inner = `
					w.u32(${srcExpr}.size);
					for (const ${item} of ${srcExpr}) {
						${genWrite(n.item, item)}
					}
				`
				break
			}
			case "object": {
				inner = Object.entries(n.shape)
					.map(([key, child]) => genWrite(child, `${srcExpr}[${JSON.stringify(key)}]`))
					.join("\n")
				break
			}
		}

		if (n.optional) {
			return `
				if (${srcExpr} === undefined || ${srcExpr} === null) {
					w.u8(0);
				} else {
					w.u8(1);
					${inner}
				}
			`
		}

		return inner
	}

	const genRead = (s: Schema<any>, outExpr: string): string => {
		const n = s._node
		let inner = ""

		switch (n.kind) {
			case "string":
			case "enum":
				inner = `${outExpr} = r.str();`
				break
			case "number":
				inner = `${outExpr} = r.f64();`
				break
			case "boolean":
				inner = `${outExpr} = r.u8() === 1;`
				break
			case "bigint":
				inner = `${outExpr} = r.i64();`
				break
			case "date":
				inner = `${outExpr} = new Date(r.f64());`
				break
			case "bytes":
				inner = `${outExpr} = r.bytes();`
				break
			case "literal":
				inner = `${outExpr} = ${JSON.stringify(n.value)};`
				break
			case "array": {
				const len = nextVar("len")
				const arr = nextVar("arr")
				const idx = nextVar("i")
				inner = `
					const ${len} = r.u32();
					const ${arr} = new Array(${len});
					for (let ${idx} = 0; ${idx} < ${len}; ${idx}++) {
						${genRead(n.item, `${arr}[${idx}]`)}
					}
					${outExpr} = ${arr};
				`
				break
			}
			case "set": {
				const len = nextVar("len")
				const set = nextVar("set")
				const idx = nextVar("i")
				const tmp = nextVar("tmp")
				inner = `
					const ${len} = r.u32();
					const ${set} = new Set();
					let ${tmp};
					for (let ${idx} = 0; ${idx} < ${len}; ${idx}++) {
						${genRead(n.item, tmp)}
						${set}.add(${tmp});
					}
					${outExpr} = ${set};
				`
				break
			}
			case "object": {
				const obj = nextVar("obj")
				const tmp = nextVar("val")
				const fields = Object.entries(n.shape)
					.map(([key, child]) => `
						${genRead(child, tmp)}
						if (${tmp} !== undefined) ${obj}[${JSON.stringify(key)}] = ${tmp};
					`)
					.join("\n")

				inner = `
					const ${obj} = {};
					let ${tmp};
					${fields}
					${outExpr} = ${obj};
				`
				break
			}
		}

		if (n.optional) {
			if (n.default) {
				const defIdx = defaults.push(n.default) - 1
				return `
					if (r.u8() === 0) {
						${outExpr} = defaults[${defIdx}]();
					} else {
						${inner}
					}
				`
			}
			return `
				if (r.u8() === 0) {
					${outExpr} = undefined;
				} else {
					${inner}
				}
			`
		}

		return inner
	}

	const writeFn = new Function(
		"ByteWriter",
		`return (value) => { const w = new ByteWriter(); ${genWrite(schema, "value")} return w.finish(); };`,
	)(ByteWriter) as (value: T) => Uint8Array

	const readFn = new Function(
		"ByteReader",
		"defaults",
		`return (bytes) => { const r = new ByteReader(bytes); let result; ${genRead(schema, "result")} return result; };`,
	)(ByteReader, defaults) as (bytes: Uint8Array) => T

	return {
		toBinary: writeFn,
		fromBinary: (bytes) => {
			try {
				return ok(readFn(bytes))
			} catch (cause) {
				return err({
					code: "SERDE_BINARY_DECODE_ERROR",
					message: cause instanceof Error ? cause.message : "Failed to decode binary payload",
					cause,
				})
			}
		},
	}
}
