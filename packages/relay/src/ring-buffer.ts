export class RingBuffer<T> {
	private buffer: Array<T | undefined>
	private head = 0 // Points to oldest item when full
	private count = 0
	private readonly capacity: number

	constructor(capacity: number) {
		this.capacity = capacity
		this.buffer = new Array<T | undefined>(Math.max(0, capacity))
	}

	push(item: T): void {
		if (this.capacity === 0) return

		if (this.count < this.capacity) {
			const index = (this.head + this.count) % this.capacity
			this.buffer[index] = item
			this.count++
		}
		else {
			// Overwrite the oldest item and advance head
			this.buffer[this.head] = item
			this.head = (this.head + 1) % this.capacity
		}
	}

	toArray(): T[] {
		const result: T[] = []
		for (let i = 0; i < this.count; i++) {
			const item = this.buffer[(this.head + i) % this.capacity]
			if (item !== undefined) {
				result.push(item)
			}
		}
		return result
	}

	clear(): void {
		this.buffer = new Array<T | undefined>(this.capacity)
		this.head = 0
		this.count = 0
	}

	get size(): number {
		return this.count
	}
}