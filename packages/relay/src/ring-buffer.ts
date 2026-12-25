export class RingBuffer<T> {
	private readonly buffer: Array<T | undefined>
	private head = 0
	private count = 0

	constructor(private readonly capacity: number) {
		this.buffer = new Array<T | undefined>(Math.max(0, capacity))
	}

	push(item: T): void {
		if (this.capacity <= 0) return

		const index = (this.head + this.count) % this.capacity
		this.buffer[index] = item

		if (this.count < this.capacity) {
			this.count++
		} else {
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

	filter(predicate: (item: T) => boolean): T[] {
		return this.toArray().filter(predicate)
	}

	clear(): void {
		this.buffer.fill(undefined)
		this.head = 0
		this.count = 0
	}

	get size(): number {
		return this.count
	}
}
