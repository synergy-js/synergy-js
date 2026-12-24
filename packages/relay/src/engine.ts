import {tryAsync, ResultAsync, type AppError, err} from "@synergy-js/verdict"
import { RingBuffer } from "./ring-buffer.ts"
import type {
	ConsumerOptions,
	DeadLetterEvent, EventEngineOptions, EventHookMap,
	EventMeta,
	Listener, OffsetStore,
	ReplayFilter,
	RequestOptions,
	Responder,
	StoredEvent,
	StreamOptions,
} from "./types.ts"

/**
 * NATS-Style Multi-Level Wildcards (* Single Token vs. > Multi-Level Tail)
 *
 * In NATS, subjects are split into tokens by . or : (we can support both . and : seamlessly):
 * - `* (Single-token wildcard)`: Matches exactly one segment (order.*.created matches
 * `order.us.created` and `order.eu.created`, but not `order.us.west.created`).
 *
 * - `> (Greedy multi-level tail wildcard)`: Matches one or more trailing segments
 * (order.> matches `order.created`, `order.us.created`, and `order.us.west.created`).
 *
 * - `Backwards compatibility`: Keep pattern === "*" matching everything and trailing foo:* working just like before.
 * */
const matchesTopic = (pattern: string, event: string): boolean => {
	if (pattern === "*" || pattern === ">" || pattern === event) {
		return true
	}

	// Legacy trailing "prefix:*" support
	if (pattern.endsWith(":*") && !pattern.includes(".")) {
		return event.startsWith(pattern.slice(0, -1))
	}

	const pTokens = pattern.split(/[.:]/)
	const eTokens = event.split(/[.:]/)

	for (let i = 0; i < pTokens.length; i++) {
		const p = pTokens[i]
		// ">" must be the last token and matches 1 or more remaining segments
		if (p === ">") {
			return i === pTokens.length - 1 && eTokens.length > i
		}
		if (i >= eTokens.length) {
			return false
		}
		if (p !== "*" && p !== eTokens[i]) {
			return false
		}
	}

	return pTokens.length === eTokens.length
}

export class EventEngine {
	private _listeners = new Map<string, Set<Listener>>()
	private _responders = new Map<string, Responder<any, any>>()
	private _offsets = new Map<string, number>()
	private _offsetStore?: OffsetStore
	private _history: RingBuffer<StoredEvent>
	private _deadLetters: RingBuffer<DeadLetterEvent>
	private _seq = 0

	constructor(optionsOrHistory: number | EventEngineOptions = 1000, maxDeadLetters = 200) {
		const opts = typeof optionsOrHistory === "number"
			? { maxHistory: optionsOrHistory, maxDeadLetters }
			: optionsOrHistory

		this._history = new RingBuffer<StoredEvent>(opts.maxHistory ?? 1000)
		this._deadLetters = new RingBuffer<DeadLetterEvent>(opts.maxDeadLetters ?? 200)
		this._offsetStore = opts.offsetStore
	}

	/** Subscribe to an exact event or wildcard pattern (e.g. "user:*", "*"). */
	on<T = unknown>(pattern: string, fn: Listener<T>, options?: ConsumerOptions): () => void {
		let set = this._listeners.get(pattern)
		if (!set) {
			set = new Set()
			this._listeners.set(pattern, set)
		}

		const group = options?.group
		const wrapped: Listener = async (payload, meta) => {
			if (group) {
				const lastOffset = this.getOffset(group)
				if (meta.id <= lastOffset) return
			}
			await fn(payload as T, meta)
			if (group) {
				const current = this._offsets.get(group) ?? 0
				if (meta.id > current) {
					this._offsets.set(group, meta.id)
					this._offsetStore?.set(group, meta.id)
				}
			}
		}

		set.add(wrapped)

		if (options?.fromBeginning) {
			const minId = group ? (this._offsets.get(group) ?? 0) + 1 : 1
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
		this._responders.set(topic, handler)
		return () => {
			if (this._responders.get(topic) === handler) {
				this._responders.delete(topic)
			}
		}
	}

	/**
	 * NATS-style RPC
	 *
	 * Send a request over the bus and return a `Verdict` `ResultAsync<TRes, AppError>`.
	 * Supports direct `await`, `.toTuple()`, `.unwrapOr()`, and fluent `.map()` / `.andThen()` chaining.
	 */
	request<TReq = unknown, TRes = unknown>(
		topic: string,
		payload?: TReq,
		options?: RequestOptions,
	): ResultAsync<TRes, AppError> {
		const handler = this._responders.get(topic)
		if (!handler) {
			return ResultAsync.fromResult(
				err({
					code: "NO_RESPONDER",
					message: `No responder registered for topic "${topic}"`,
				}),
			)
		}

		const timeoutMs = options?.timeoutMs ?? 5000
		const meta: EventMeta = {
			id: ++this._seq,
			event: topic,
			timestamp: Date.now(),
			correlationId: `req_${this._seq}`,
		}
		this._history.push({ meta, payload })

		const signal = AbortSignal.timeout(timeoutMs)

		return tryAsync(
			() =>
				Promise.race([
					Promise.resolve(handler(payload, meta)),
					new Promise<never>((_, reject) => {
						signal.addEventListener(
							"abort",
							() => reject(new DOMException(`Request "${topic}" timed out after ${timeoutMs}ms`, "TimeoutError")),
							{ once: true },
						)
					}),
				]),
			{
				mapError: (cause): AppError =>
					cause instanceof DOMException && cause.name === "TimeoutError"
						? {
							code: "REQUEST_TIMEOUT",
							message: `Request "${topic}" timed out after ${timeoutMs}ms`,
							cause,
						}
						: {
							code: "REQUEST_FAILED",
							message: cause instanceof Error ? cause.message : String(cause),
							cause,
						},
			},
		)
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
		const meta: EventMeta = { id: ++this._seq, event, timestamp: Date.now() }
		this._history.push({ meta, payload })
		await this.dispatchSerial(event, payload, meta)
		return meta
	}

	/** Emit an event to all matching listeners and record it in the ring buffer. */
	async emit<T = unknown>(event: string, payload?: T): Promise<EventMeta> {
		const meta: EventMeta = { id: ++this._seq, event, timestamp: Date.now() }
		this._history.push({ meta, payload })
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
		let matches = this._history.toArray().filter((entry) => {
			if (filter?.event && !matchesTopic(filter.event, entry.meta.event)) {
				return false
			}
			return !(filter?.sinceId !== undefined && entry.meta.id < filter.sinceId);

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
		return this._deadLetters.toArray()
	}

	/** Re-emit all buffered dead-letter events and clear the dead-letter queue. */
	async retryDeadLetters(): Promise<number> {
		const failed = this._deadLetters.toArray()
		this._deadLetters.clear()
		for (const entry of failed) {
			await this.dispatch(entry.originalMeta.event, entry.payload, {
				...entry.originalMeta,
				replayed: true,
			})
		}
		return failed.length
	}

	getOffset(group: string): number {
		return this._offsets.get(group) ?? this._offsetStore?.get(group) ?? 0
	}

	resetOffset(group: string): void {
		this._offsets.delete(group)
		this._offsetStore?.delete?.(group)
	}

	inspect(): readonly StoredEvent[] {
		return this._history.toArray()
	}

	clearHistory(): void {
		this._history.clear()
	}

	/** Snapshot of active topics, RPC _responders, and consumer group _offsets for DevTools. */
	stats() {
		return {
			seq: this._seq,
			historySize: this._history.size,
			deadLetterCount: this._deadLetters.size,
			topics: Array.from(this._listeners.entries()).map(([pattern, set]) => ({
				pattern,
				subscribers: set.size,
			})),
			responders: Array.from(this._responders.keys()),
			offsets: Object.fromEntries(this._offsets),
		}
	}

	private async catchUp(pattern: string, minId: number, listener: Listener): Promise<void> {
		const missed = this._history
			.toArray()
			.filter((entry) => entry.meta.id >= minId && matchesTopic(pattern, entry.meta.event))

		for (const entry of missed) {
			await listener(entry.payload, { ...entry.meta, replayed: true })
		}
	}

	private async dispatch(event: string, payload: unknown, meta: EventMeta): Promise<void> {
		const tasks: Array<Promise<void>> = []
		for (const [pattern, set] of this._listeners) {
			if (set.size === 0 || !matchesTopic(pattern, event)) {
				continue
			}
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
							this._deadLetters.push(dlqEntry)
							return this.dispatch("$dead-letter", dlqEntry, {
								id: ++this._seq,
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
		for (const [pattern, set] of this._listeners) {
			if (set.size === 0 || !matchesTopic(pattern, event)) {
				continue
			}
			for (const fn of set) {
				try {
					await fn(payload, meta)
				} catch (error) {
					if (event === "$dead-letter") {
						continue
					}
					const dlqEntry: DeadLetterEvent = {
						originalMeta: meta,
						payload,
						error,
						failedAt: Date.now(),
					}
					this._deadLetters.push(dlqEntry)
					await this.dispatch("$dead-letter", dlqEntry, {
						id: ++this._seq,
						event: "$dead-letter",
						timestamp: Date.now(),
					})
				}
			}
		}
	}
}

export const events: EventEngine = new EventEngine()
