export class RingBuffer<T> {
	private _buffer: Array<T | undefined>
	private _head = 0 // Points to the oldest item when full
	private _count = 0
	private readonly _capacity: number

	constructor(capacity: number) {
		this._capacity = capacity
		this._buffer = new Array<T | undefined>(Math.max(0, capacity))
	}

	push(item: T): void {
		if (this._capacity === 0) return

		if (this._count < this._capacity) {
			const index = (this._head + this._count) % this._capacity
			this._buffer[index] = item
			this._count++
		}
		else {
			// Overwrite the oldest item and advance _head
			this._buffer[this._head] = item
			this._head = (this._head + 1) % this._capacity
		}
	}

	toArray(): T[] {
		const result: T[] = []
		for (let i = 0; i < this._count; i++) {
			const item = this._buffer[(this._head + i) % this._capacity]
			if (item !== undefined) {
				result.push(item)
			}
		}
		return result
	}

	clear(): void {
		this._buffer = new Array<T | undefined>(this._capacity)
		this._head = 0
		this._count = 0
	}

	get size(): number {
		return this._count
	}
}