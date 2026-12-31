import {type AppError, tryAsync} from "@synergy-js/verdict"
import type {StreamSubscription} from "./types.ts"

const createNotifier = () => {
	let resolve: (() => void) | null = null
	return {
		wait(): Promise<void> {
			return new Promise<void>((r) => {
				resolve = r
			})
		},
		trigger(): void {
			const fn = resolve
			resolve = null
			fn?.()
		},
	}
}

export class EventStream<T> implements AsyncIterable<T> {
	private readonly source: () => AsyncIterable<T>

	constructor(source: AsyncIterable<T> | (() => AsyncIterator<T>)) {
		this.source =
			typeof source === "function"
				? () => ({
					[Symbol.asyncIterator]() {
						return source()
					},
				})
				: () => source
	}

	async *[Symbol.asyncIterator](): AsyncGenerator<T, void, undefined> {
		for await (const item of this.source()) {
			yield item
		}
	}

	map<U>(fn: (value: T, index: number) => U | Promise<U>): EventStream<U> {
		const parent = this
		return new EventStream<U>(async function* () {
			let i = 0
			for await (const item of parent) {
				yield await fn(item, i++)
			}
		})
	}

	filter(predicate: (value: T, index: number) => boolean | Promise<boolean>): EventStream<T> {
		const parent = this
		return new EventStream<T>(async function* () {
			let i = 0
			for await (const item of parent) {
				if (await predicate(item, i++)) {
					yield item
				}
			}
		})
	}

	tap(fn: (value: T) => void | Promise<void>): EventStream<T> {
		const parent = this
		return new EventStream<T>(async function* () {
			for await (const item of parent) {
				await fn(item)
				yield item
			}
		})
	}

	take(count: number): EventStream<T> {
		const parent = this
		return new EventStream<T>(async function* () {
			if (count <= 0) {
				return
			}
			let taken = 0
			for await (const item of parent) {
				yield item
				if (++taken >= count) break
			}
		})
	}

	takeUntil(signal: AbortSignal): EventStream<T> {
		const parent = this
		return new EventStream<T>(async function* () {
			if (signal.aborted) {
				return
			}
			const iterator = parent[Symbol.asyncIterator]()
			const abortPromise = new Promise<{ done: true; value: undefined }>((resolve) => {
				signal.addEventListener(
					"abort",
					() => resolve({ done: true, value: undefined }),
					{ once: true },
				)
			})

			try {
				while (!signal.aborted) {
					const result = await Promise.race([iterator.next(), abortPromise])
					if (result.done) {
						break
					}
					yield result.value
				}
			}
			finally {
				if (iterator.return) {
					await iterator.return()
				}
			}
		})
	}

	debounceTime(ms: number): EventStream<T> {
		const parent = this
		return new EventStream<T>(async function* () {
			let hasValue = false
			let latestValue: T | undefined
			let done = false
			const notifier = createNotifier()
			let timer: ReturnType<typeof setTimeout> | null = null

			const pump = (async () => {
				try {
					for await (const item of parent) {
						hasValue = true
						latestValue = item
						if (timer) clearTimeout(timer)
						timer = setTimeout(() => {
							timer = null
							notifier.trigger()
						}, ms)
					}
				}
				finally {
					done = true
					if (timer) clearTimeout(timer)
					notifier.trigger()
				}
			})()

			while (!done || hasValue) {
				if (!hasValue || timer !== null) {
					await notifier.wait()
				}
				if (hasValue && (timer === null || done)) {
					const val = latestValue as T
					hasValue = false
					latestValue = undefined
					yield val
				}
			}
			await pump
		})
	}

	bufferTime(ms: number, maxCount = Infinity): EventStream<T[]> {
		const parent = this
		return new EventStream<T[]>(async function* () {
			let buffer: T[] = []
			let done = false
			const notifier = createNotifier()
			let timer: ReturnType<typeof setTimeout> | null = null

			const scheduleFlush = () => {
				if (timer) return
				timer = setTimeout(() => {
					timer = null
					notifier.trigger()
				}, ms)
			}

			const pump = (async () => {
				try {
					for await (const item of parent) {
						buffer.push(item)
						if (buffer.length >= maxCount) {
							if (timer) {
								clearTimeout(timer)
								timer = null
							}
							notifier.trigger()
						}
						else {
							scheduleFlush()
						}
					}
				}
				finally {
					done = true
					if (timer) {
						clearTimeout(timer)
					}
					timer = null
					notifier.trigger()
				}
			})()

			while (!done || buffer.length > 0) {
				if (buffer.length === 0 || (timer !== null && buffer.length < maxCount && !done)) {
					await notifier.wait()
				}
				if (buffer.length > 0 && (timer === null || buffer.length >= maxCount || done)) {
					const batch = buffer
					buffer = []
					yield batch
				}
			}
			await pump
		})
	}

	static merge<U>(...streams: EventStream<U>[]): EventStream<U> {
		return new EventStream<U>(async function* () {
			const queue: U[] = []
			let active = streams.length
			let streamError: unknown = null
			let hasError = false
			const notifier = createNotifier()
			const abortController = new AbortController()

			if (active === 0) return

			for (const s of streams) {
				void tryAsync(async () => {
					for await (const item of s.takeUntil(abortController.signal)) {
						if (hasError) break
						queue.push(item)
						notifier.trigger()
					}
				}).then((res) => {
					if (res.isErr() && !hasError) {
						hasError = true
						streamError = res.error
						abortController.abort()
					}
					active--
					notifier.trigger()
				})
			}

			while ((active > 0 || queue.length > 0) && !hasError) {
				if (queue.length === 0) {
					await notifier.wait()
				}
				while (queue.length > 0 && !hasError) {
					yield queue.shift() as U
				}
			}

			if (hasError) {
				throw streamError
			}
		})
	}


	subscribe(onNext: (value: T) => void | Promise<void>, onError?: (err: AppError) => void, onComplete?: () => void): StreamSubscription {
		const controller = new AbortController()
		let closed = false

		void tryAsync(async () => {
			for await (const item of this.takeUntil(controller.signal)) {
				if (controller.signal.aborted) {
					break
				}
				await onNext(item)
			}
		}, "EVENT_STREAM_ERROR").then((res) => {
			closed = true
			if (controller.signal.aborted) {
				return
			}
			if (res.isOk()) {
				onComplete?.()
			}
			else {
				onError?.(res.error)
			}
		})

		return {
			get closed() {
				return closed
			},
			unsubscribe() {
				closed = true
				controller.abort()
			},
		}
	}
}
