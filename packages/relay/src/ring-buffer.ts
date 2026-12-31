export class RingBuffer<T> {
	private readonly _buffer: Array<T | undefined>
	private _head = 0
	private _count = 0

	constructor(private readonly capacity: number) {
		this._buffer = new Array<T | undefined>(Math.max(0, capacity))
	}

	push(item: T): void {
		if (this.capacity <= 0) {
			return
		}

		const index = (this._head + this._count) % this.capacity
		this._buffer[index] = item

		if (this._count < this.capacity) {
			this._count++
		}
		else {
			this._head = (this._head + 1) % this.capacity
		}
	}

	toArray(): T[] {
		const result: T[] = []
		for (let i = 0; i < this._count; i++) {
			const item = this._buffer[(this._head + i) % this.capacity]
			if (item !== undefined) {
				result.push(item)
			}
		}
		return result
	}

	filter(predicate: (item: T) => boolean): T[] {
		return this.toArray().filter(predicate)
	}

	clear(): void {
		this._buffer.fill(undefined)
		this._head = 0
		this._count = 0
	}

	get size(): number {
		return this._count
	}
}
