import { RingBuffer } from "./ring-buffer.ts"
import type {
	ConsumerOptions,
	DeadLetterEvent, EventHookMap,
	EventMeta,
	Listener,
	ReplayFilter,
	RequestOptions,
	Responder,
	StoredEvent,
	StreamOptions,
} from "./types.ts"

const matchesTopic = (pattern: string, event: string): boolean => {
	if (pattern === "*" || pattern === event) return true
	if (pattern.endsWith("*")) {
		return event.startsWith(pattern.slice(0, -1))
	}
	return false
}

export class EventEngine {
	private listeners = new Map<string, Set<Listener>>()
	private responders = new Map<string, Responder<any, any>>()
	private offsets = new Map<string, number>()
	private history: RingBuffer<StoredEvent>
	private deadLetters: RingBuffer<DeadLetterEvent>
	private seq = 0

	constructor(maxHistory = 1000, maxDeadLetters = 200) {
		this.history = new RingBuffer<StoredEvent>(maxHistory)
		this.deadLetters = new RingBuffer<DeadLetterEvent>(maxDeadLetters)
	}

	/** Subscribe to an exact event or wildcard pattern (e.g. "user:*", "*"). */
	on<T = unknown>(pattern: string, fn: Listener<T>, options?: ConsumerOptions): () => void {
		let set = this.listeners.get(pattern)
		if (!set) {
			set = new Set()
			this.listeners.set(pattern, set)
		}

		const group = options?.group
		const wrapped: Listener = async (payload, meta) => {
			if (group) {
				const lastOffset = this.offsets.get(group) ?? 0
				if (meta.id <= lastOffset) return
			}
			await fn(payload as T, meta)
			if (group) {
				const current = this.offsets.get(group) ?? 0
				if (meta.id > current) this.offsets.set(group, meta.id)
			}
		}

		set.add(wrapped)

		if (options?.fromBeginning) {
			const minId = group ? (this.offsets.get(group) ?? 0) + 1 : 1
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
		this.responders.set(topic, handler)
		return () => {
			if (this.responders.get(topic) === handler) {
				this.responders.delete(topic)
			}
		}
	}

	/**
	 * NATS-style RPC: Send a request over the bus and await the responder's return value.
	 */
	async request<TReq = unknown, TRes = unknown>(
		topic: string,
		payload?: TReq,
		options?: RequestOptions,
	): Promise<TRes> {
		const handler = this.responders.get(topic)
		if (!handler) {
			throw new Error(`No responder registered for topic "${topic}"`)
		}

		const timeoutMs = options?.timeoutMs ?? 5000
		const meta: EventMeta = {
			id: ++this.seq,
			event: topic,
			timestamp: Date.now(),
			correlationId: `req_${this.seq}`,
		}
		this.history.push({ meta, payload })

		let timer: ReturnType<typeof setTimeout> | undefined
		try {
			return await Promise.race([
				Promise.resolve(handler(payload, meta)),
				new Promise<never>((_, reject) => {
					timer = setTimeout(
						() => reject(new Error(`Request "${topic}" timed out after ${timeoutMs}ms`)),
						timeoutMs,
					)
				}),
			])
		} finally {
			if (timer) clearTimeout(timer)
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
		const meta: EventMeta = { id: ++this.seq, event, timestamp: Date.now() }
		this.history.push({ meta, payload })
		await this.dispatchSerial(event, payload, meta)
		return meta
	}

	/** Emit an event to all matching listeners and record it in the ring buffer. */
	async emit<T = unknown>(event: string, payload?: T): Promise<EventMeta> {
		const meta: EventMeta = { id: ++this.seq, event, timestamp: Date.now() }
		this.history.push({ meta, payload })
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
		let matches = this.history.toArray().filter((entry) => {
			if (filter?.event && !matchesTopic(filter.event, entry.meta.event)) return false
			if (filter?.sinceId !== undefined && entry.meta.id < filter.sinceId) return false
			return true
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
		return this.deadLetters.toArray()
	}

	/** Re-emit all buffered dead-letter events and clear the dead-letter queue. */
	async retryDeadLetters(): Promise<number> {
		const failed = this.deadLetters.toArray()
		this.deadLetters.clear()
		for (const entry of failed) {
			await this.dispatch(entry.originalMeta.event, entry.payload, {
				...entry.originalMeta,
				replayed: true,
			})
		}
		return failed.length
	}

	getOffset(group: string): number {
		return this.offsets.get(group) ?? 0
	}

	resetOffset(group: string): void {
		this.offsets.delete(group)
	}

	inspect(): readonly StoredEvent[] {
		return this.history.toArray()
	}

	clearHistory(): void {
		this.history.clear()
	}

	/** Snapshot of active topics, RPC responders, and consumer group offsets for DevTools. */
	stats() {
		return {
			seq: this.seq,
			historySize: this.history.size,
			deadLetterCount: this.deadLetters.size,
			topics: Array.from(this.listeners.entries()).map(([pattern, set]) => ({
				pattern,
				subscribers: set.size,
			})),
			responders: Array.from(this.responders.keys()),
			offsets: Object.fromEntries(this.offsets),
		}
	}

	private async catchUp(pattern: string, minId: number, listener: Listener): Promise<void> {
		const missed = this.history
			.toArray()
			.filter((entry) => entry.meta.id >= minId && matchesTopic(pattern, entry.meta.event))
		for (const entry of missed) {
			await listener(entry.payload, { ...entry.meta, replayed: true })
		}
	}

	private async dispatch(event: string, payload: unknown, meta: EventMeta): Promise<void> {
		const tasks: Array<Promise<void>> = []
		for (const [pattern, set] of this.listeners) {
			if (set.size === 0 || !matchesTopic(pattern, event)) continue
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
							this.deadLetters.push(dlqEntry)
							return this.dispatch("$dead-letter", dlqEntry, {
								id: ++this.seq,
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
		for (const [pattern, set] of this.listeners) {
			if (set.size === 0 || !matchesTopic(pattern, event)) continue
			for (const fn of set) {
				try {
					await fn(payload, meta)
				} catch (error) {
					if (event === "$dead-letter") continue
					const dlqEntry: DeadLetterEvent = {
						originalMeta: meta,
						payload,
						error,
						failedAt: Date.now(),
					}
					this.deadLetters.push(dlqEntry)
					await this.dispatch("$dead-letter", dlqEntry, {
						id: ++this.seq,
						event: "$dead-letter",
						timestamp: Date.now(),
					})
				}
			}
		}
	}
}

export const events: EventEngine = new EventEngine()
