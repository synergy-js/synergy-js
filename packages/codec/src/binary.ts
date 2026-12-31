const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class ByteWriter {
	public buf: Uint8Array<ArrayBuffer> = new Uint8Array(1024)
	public view: DataView<ArrayBuffer> = new DataView(this.buf.buffer)
	public offset = 0

	reset(): void {
		this.offset = 0
	}

	ensure(bytes: number): void {
		if (this.offset + bytes <= this.buf.length) return
		let nextSize = this.buf.length * 2
		while (nextSize < this.offset + bytes) nextSize *= 2
		const next = new Uint8Array(nextSize)
		next.set(this.buf.subarray(0, this.offset))
		this.buf = next
		this.view = new DataView(this.buf.buffer)
	}

	u8(v: number): void {
		this.ensure(1)
		this.buf[this.offset++] = v
	}

	u32(v: number): void {
		this.ensure(4)
		this.view.setUint32(this.offset, v, true)
		this.offset += 4
	}

	f64(v: number): void {
		this.ensure(8)
		this.view.setFloat64(this.offset, v, true)
		this.offset += 8
	}

	i64(v: bigint): void {
		this.ensure(8)
		this.view.setBigInt64(this.offset, v, true)
		this.offset += 8
	}

	str(v: string): void {
		const maxBytes = v.length * 3
		this.ensure(4 + maxBytes)
		const lenOffset = this.offset
		this.offset += 4
		const { written } = encoder.encodeInto(v, this.buf.subarray(this.offset))
		this.view.setUint32(lenOffset, written, true)
		this.offset += written
	}

	bytes(v: Uint8Array): void {
		this.u32(v.length)
		this.ensure(v.length)
		this.buf.set(v, this.offset)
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
		if (this.offset + 1 > this.buf.length) throw new Error("Unexpected EOF")
		return this.buf[this.offset++]!
	}

	u32(): number {
		if (this.offset + 4 > this.buf.length) throw new Error("Unexpected EOF")
		const v = this.view.getUint32(this.offset, true)
		this.offset += 4
		return v
	}

	f64(): number {
		if (this.offset + 8 > this.buf.length) throw new Error("Unexpected EOF")
		const v = this.view.getFloat64(this.offset, true)
		this.offset += 8
		return v
	}

	i64(): bigint {
		if (this.offset + 8 > this.buf.length) throw new Error("Unexpected EOF")
		const v = this.view.getBigInt64(this.offset, true)
		this.offset += 8
		return v
	}

	str(): string {
		const len = this.u32()
		if (this.offset + len > this.buf.length) throw new Error("Unexpected EOF")
		const slice = this.buf.subarray(this.offset, this.offset + len)
		this.offset += len
		return decoder.decode(slice)
	}

	bytes(): Uint8Array {
		const len = this.u32()
		if (this.offset + len > this.buf.length) throw new Error("Unexpected EOF")
		const slice = this.buf.slice(this.offset, this.offset + len)
		this.offset += len
		return slice
	}
}
