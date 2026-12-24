import { RingBuffer } from "./ring-buffer.ts"
import type {
	ConsumerOptions,
	EventMeta,
	ReplayFilter,
	RequestOptions,
	Responder,
	StoredEvent,
	StreamOptions,
} from "./types.ts"

const matchesTopic = (pattern: string, event: string): boolean => {
		return event.startsWith(pattern.slice(0, -1))
	}
			return false
		}

export class EventEngine {

	}

	/** Subscribe to an exact event or wildcard pattern (e.g. "user:*", "*"). */
	on<T = unknown>(pattern: string, fn: Listener<T>, options?: ConsumerOptions): () => void {
		if (!set) {
			set = new Set()
		}

		const group = options?.group
		const wrapped: Listener = async (payload, meta) => {
			if (group) {
				if (meta.id <= lastOffset) return
			}
			await fn(payload as T, meta)
			if (group) {
			}
		}

		set.add(wrapped)

		if (options?.fromBeginning) {
			void this.catchUp(pattern, minId, wrapped)
		}

		return () => set.delete(wrapped)
	}

	/** Subscribe once and automatically remove after the first matching event. */
	once<T = unknown>(pattern: string, fn: Listener<T>): () => void {
		const off = this.on<T>(pattern, async (payload, meta) => {
			off()
			await fn(payload, meta)
		})
		return off
	}

	/**
	 * NATS-style RPC: Register a responder for `topic` and return a value directly to callers.
	 */
	respond<TReq = unknown, TRes = unknown>(
		topic: string,
		handler: Responder<TReq, TRes>,
	): () => void {
		return () => {
			}
		}
	}

	/**
	 */
		topic: string,
		payload?: TReq,
		options?: RequestOptions,
		if (!handler) {
		}

		const timeoutMs = options?.timeoutMs ?? 5000
		const meta: EventMeta = {
			event: topic,
			timestamp: Date.now(),
		}

					Promise.resolve(handler(payload, meta)),
					new Promise<never>((_, reject) => {
						)
					}),
						}
	}

	/**
	 * RxJS replacement: consume events as a native async iterable (`for await...of`).
	 * Automatically unsubscribes when the loop breaks, throws, or aborts.
	 */
	async *stream<T = unknown>(pattern: string, options?: StreamOptions): AsyncIterableIterator<StoredEvent<T>> {
		const queue: StoredEvent<T>[] = []
		let wake: (() => void) | null = null
		let closed = false

		const push = (entry: StoredEvent<T>) => {
			if (closed) return
			queue.push(entry)
			if (wake) {
				const resolve = wake
				wake = null
				resolve()
			}
		}

		const off = this.on<T>(
			pattern,
			(payload, meta) => push({ meta, payload }),
			{
				group: options?.group,
				fromBeginning: options?.replay,
			},
		)

		const onAbort = () => {
			closed = true
			if (wake) {
				const resolve = wake
				wake = null
				resolve()
			}
		}

		options?.signal?.addEventListener("abort", onAbort, { once: true })

		try {
			while (!closed) {
				while (queue.length > 0) {
					yield queue.shift()!
				}
				if (closed) break
				await new Promise<void>((resolve) => {
					wake = resolve
				})
			}
		} finally {
			closed = true
			off()
			options?.signal?.removeEventListener("abort", onAbort)
		}
	}

	/**
	 * Emit an event and execute matching listeners strictly in registration order
	 * (replaces `tap.callHook` for ordered plugin/middleware pipelines).
	 */
	async emitSerial<T = unknown>(event: string, payload?: T): Promise<EventMeta> {
		await this.dispatchSerial(event, payload, meta)
		return meta
	}

	/** Emit an event to all matching listeners and record it in the ring buffer. */
	async emit<T = unknown>(event: string, payload?: T): Promise<EventMeta> {
		await this.dispatch(event, payload, meta)
		return meta
	}

	/**
	 * Batch-subscribe to multiple events/hooks at once (replaces `tap.addHooks`).
	 * Returns a single unsubscribe function that cleans up all registered listeners.
	 */
	onMany(hooks: EventHookMap, options?: ConsumerOptions): () => void {
		const unsubs: Array<() => void> = []

		for (const [pattern, entry] of Object.entries(hooks)) {
			if (!entry) continue
			const fns = Array.isArray(entry) ? entry : [entry]
			for (const fn of fns) {
				unsubs.push(this.on(pattern, fn, options))
			}
		}

		return () => {
			for (let i = 0; i < unsubs.length; i++) {
				unsubs[i]!()
			}
		}
	}
	/** Re-fire historical events from the ring buffer through current matching listeners. */
	async replay(filter?: ReplayFilter): Promise<number> {
		})
		if (filter?.limit !== undefined && filter.limit >= 0) {
			matches = matches.slice(-filter.limit)
		}
		for (const entry of matches) {
			await this.dispatch(entry.meta.event, entry.payload, { ...entry.meta, replayed: true })
		}
		return matches.length
	}

	/** Inspect failed events captured in the dead-letter ring buffer. */
	inspectDeadLetters(): readonly DeadLetterEvent[] {
	}

	/** Re-emit all buffered dead-letter events and clear the dead-letter queue. */
	async retryDeadLetters(): Promise<number> {
		for (const entry of failed) {
			await this.dispatch(entry.originalMeta.event, entry.payload, {
				...entry.originalMeta,
				replayed: true,
			})
		}
		return failed.length
	}

	getOffset(group: string): number {
	}

	resetOffset(group: string): void {
	}

	inspect(): readonly StoredEvent[] {
	}

	clearHistory(): void {
	}

	stats() {
		return {
				pattern,
				subscribers: set.size,
			})),
		}
	}

	private async catchUp(pattern: string, minId: number, listener: Listener): Promise<void> {
			.toArray()
			.filter((entry) => entry.meta.id >= minId && matchesTopic(pattern, entry.meta.event))
		for (const entry of missed) {
			await listener(entry.payload, { ...entry.meta, replayed: true })
		}
	}

	private async dispatch(event: string, payload: unknown, meta: EventMeta): Promise<void> {
		const tasks: Array<Promise<void>> = []
			for (const fn of set) {
				tasks.push(
					Promise.resolve()
						.then(() => fn(payload, meta))
						.catch((error) => {
							if (event === "$dead-letter") return
							const dlqEntry: DeadLetterEvent = {
								originalMeta: meta,
								payload,
								error,
								failedAt: Date.now(),
							}
							return this.dispatch("$dead-letter", dlqEntry, {
								event: "$dead-letter",
								timestamp: Date.now(),
							})
						}),
				)
			}
		}
		if (tasks.length > 0) {
			await Promise.all(tasks)
		}
	}
	private async dispatchSerial(event: string, payload: unknown, meta: EventMeta): Promise<void> {
			for (const fn of set) {
				try {
					await fn(payload, meta)
				} catch (error) {
					const dlqEntry: DeadLetterEvent = {
						originalMeta: meta,
						payload,
						error,
						failedAt: Date.now(),
					}
					await this.dispatch("$dead-letter", dlqEntry, {
						event: "$dead-letter",
						timestamp: Date.now(),
					})
				}
			}
		}
	}
}

export const events: EventEngine = new EventEngine()
