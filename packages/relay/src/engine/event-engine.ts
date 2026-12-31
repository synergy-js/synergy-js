import type {AppError, Result} from "@synergy-js/verdict"
import {createMemoryOffsetStore} from "../persistence.ts"
import {EventStream} from "../stream.ts"
import type {
	ConsumerOptions,
	DeadLetterEntry,
	EmitOptions,
	EngineOptions,
	EngineStats,
	EventHandler,
	EventMeta,
	OffsetStore,
	ReplayFilter,
	RequestHandler,
	RequestOptions,
	StoredEvent,
	StreamOptions,
} from "../types.ts"
import {Dispatcher} from "./dispatcher.ts"
import {ReplayLog} from "./replay.ts"
import {RpcBroker} from "./rpc.ts"

const createStreamNotifier = () => {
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

export class EventEngine<TEvents extends Record<string, any> = Record<string, any>> {
	private readonly offsets: OffsetStore
	private readonly dispatcher: Dispatcher
	private readonly log: ReplayLog
	private readonly rpc: RpcBroker
	private nextEventId = 1

	constructor(options: EngineOptions = {}) {
		this.offsets = options.offsetStore ?? createMemoryOffsetStore()
		this.dispatcher = new Dispatcher(
			this.offsets,
			options.deadLetterSize ?? 100,
			options.onUnhandledError,
		)
		this.log = new ReplayLog(options.historySize ?? 500, this.offsets)
		this.rpc = new RpcBroker(options.requestTimeoutMs ?? 5000)
	}

	async emit<K extends keyof TEvents & string>(
		event: K,
		...[payload, optionsOrCorrelationId]: undefined extends TEvents[K]
			? [payload?: TEvents[K], optionsOrCorrelationId?: string | EmitOptions]
			: [payload: TEvents[K], optionsOrCorrelationId?: string | EmitOptions]
	): Promise<StoredEvent<TEvents[K]>> {
		const opts: EmitOptions =
			typeof optionsOrCorrelationId === "string"
				? {correlationId: optionsOrCorrelationId}
				: (optionsOrCorrelationId ?? {})

		const meta: EventMeta = {
			id: this.nextEventId++,
			event,
			timestamp: Date.now(),
			...(opts.correlationId !== undefined ? {correlationId: opts.correlationId} : {}),
			...(opts.causationId !== undefined ? {causationId: opts.causationId} : {}),
			...(opts.replyTo !== undefined ? {replyTo: opts.replyTo} : {}),
			...(opts.headers !== undefined ? {headers: opts.headers} : {}),
		}

		const stored: StoredEvent<TEvents[K]> = { meta, payload: payload as TEvents[K] }

		this.log.record(stored)
		await this.dispatcher.dispatch(stored)
		return stored
	}

	async emitSerial<K extends keyof TEvents & string>(
		events: Array<{ topic: K; payload: TEvents[K]; options?: EmitOptions }>,
	): Promise<Array<StoredEvent<TEvents[K]>>>

	async emitSerial<K extends keyof TEvents & string>(
		event: K,
		...[payload, optionsOrCorrelationId]: undefined extends TEvents[K]
			? [payload?: TEvents[K], optionsOrCorrelationId?: string | EmitOptions]
			: [payload: TEvents[K], optionsOrCorrelationId?: string | EmitOptions]
	): Promise<StoredEvent<TEvents[K]>>

	async emitSerial(
		eventsOrTopic: Array<{ topic: any; payload: any; options?: EmitOptions }> | string,
		payload?: unknown,
		optionsOrCorrelationId?: string | EmitOptions,
	): Promise<any> {
		if (Array.isArray(eventsOrTopic)) {
			const results: StoredEvent[] = []
			for (const item of eventsOrTopic) {
				results.push(await this.emit(item.topic, item.payload, item.options))
			}
			return results
		}
		return this.emit(eventsOrTopic as any, payload as any, optionsOrCorrelationId)
	}

	on<T = unknown>(
		pattern: string,
		handler: EventHandler<T>,
		options: ConsumerOptions = {},
	): () => void {
		const {sub, unsubscribe} = this.dispatcher.add(pattern, handler, options, false)

		if (options.fromBeginning || options.group) {
			void this.log.catchUp(sub, this.dispatcher, options)
		}

		return unsubscribe
	}

	once<T = unknown>(
		pattern: string,
		handler: EventHandler<T>,
		options: ConsumerOptions = {},
	): () => void {
		return this.dispatcher.add(pattern, handler, options, true).unsubscribe
	}

	onMany<T = unknown>(
		patterns: string[],
		handler: EventHandler<T>,
		options?: ConsumerOptions,
	): () => void

	onMany(
		handlers: { [K in keyof TEvents & string]?: EventHandler<TEvents[K]> | Array<EventHandler<TEvents[K]>> } &
			Record<string, EventHandler<any> | Array<EventHandler<any>>>,
		options?: ConsumerOptions,
	): () => void

	onMany(
		patternsOrHandlers: string[] | Record<string, EventHandler<any> | Array<EventHandler<any>>>,
		handlerOrOptions?: EventHandler<any> | ConsumerOptions,
		maybeOptions?: ConsumerOptions,
	): () => void {
		if (Array.isArray(patternsOrHandlers)) {
			const unsubs = patternsOrHandlers.map((p) =>
				this.on(p, handlerOrOptions as EventHandler<any>, maybeOptions ?? {}),
			)
			return () => {
				for (const unsub of unsubs) unsub()
			}
		}

		const opts = (handlerOrOptions as ConsumerOptions) ?? {}
		const unsubs: Array<() => void> = []

		for (const [pattern, entry] of Object.entries(patternsOrHandlers)) {
			if (!entry) continue
			const list = Array.isArray(entry) ? entry : [entry]
			for (const fn of list) {
				unsubs.push(this.on(pattern, fn, opts))
			}
		}

		return () => {
			for (const unsub of unsubs) unsub()
		}
	}

	stream<T = unknown>(pattern: string, options: StreamOptions = {}): EventStream<StoredEvent<T>> {
		return new EventStream<StoredEvent<T>>(() => this.createRawStream<T>(pattern, options))
	}

	private async* createRawStream<T>(
		pattern: string,
		options: StreamOptions,
	): AsyncGenerator<StoredEvent<T>> {
		const queue: Array<StoredEvent<T>> = []
		const notifier = createStreamNotifier()
		let closed = false

		const maxQueueSize = options.maxQueueSize ?? Infinity
		const overflowStrategy = options.overflowStrategy ?? "drop-oldest"

		const unsub = this.on<T>(
			pattern,
			async (payload, meta) => {
				if (closed) return
				if (queue.length >= maxQueueSize) {
					if (overflowStrategy === "drop-newest") return
					if (overflowStrategy === "error") {
						throw new Error(`Stream queue overflow for pattern "${pattern}"`)
					}
					queue.shift()
				}
				queue.push({payload, meta})
				notifier.trigger()
			},
			{
				group: options.group,
				fromBeginning: options.replay,
			},
		)

		const onAbort = () => {
			closed = true
			unsub()
			notifier.trigger()
		}

		if (options.signal) {
			if (options.signal.aborted) {
				onAbort()
				return
			}
			options.signal.addEventListener("abort", onAbort, {once: true})
		}

		try {
			while (!closed) {
				if (queue.length === 0) {
					await notifier.wait()
				}
				while (queue.length > 0 && !closed) {
					yield queue.shift()!
				}
			}
		} finally {
			closed = true
			unsub()
			options.signal?.removeEventListener("abort", onAbort)
		}
	}

	respond<TReq = unknown, TRes = unknown>(
		topic: string,
		handler: RequestHandler<TReq, TRes>,
	): () => void {
		return this.rpc.register(topic, handler)
	}

	async request<TReq = unknown, TRes = unknown>(
		topic: string,
		payload: TReq,
		options: RequestOptions = {},
	): Promise<Result<TRes, AppError>> {
		const meta: EventMeta = {
			id: this.nextEventId++,
			event: topic,
			timestamp: Date.now(),
			...(options.correlationId !== undefined ? {correlationId: options.correlationId} : {}),
			...(options.headers !== undefined ? {headers: options.headers} : {}),
		}
		return this.rpc.request(topic, payload, meta, options)
	}

	replay<T = unknown>(filter: ReplayFilter = {}): Array<StoredEvent<T>> {
		return this.log.query<T>(filter)
	}

	getHistory(): StoredEvent[] {
		return this.log.all()
	}

	inspect(): StoredEvent[] {
		return this.log.all()
	}

	clearHistory(): void {
		this.log.clear()
	}

	getDeadLetters(): DeadLetterEntry[] {
		return this.dispatcher.getDeadLetters()
	}

	clearDeadLetters(): void {
		this.dispatcher.clearDeadLetters()
	}

	async retryDeadLetters(): Promise<void> {
		const entries = this.dispatcher.getDeadLetters()
		this.dispatcher.clearDeadLetters()

		for (const entry of entries) {
			await this.emit(
				entry.originalMeta.event as keyof TEvents & string,
				entry.payload as TEvents[keyof TEvents & string],
				entry.originalMeta.correlationId,
			)
		}
	}

	async resetOffset(group: string): Promise<void> {
		await this.offsets.delete(group)
	}

	stats(): EngineStats {
		const rawOffsets = this.offsets.entries?.()
		const offsets =
			rawOffsets && !(rawOffsets instanceof Promise) ? rawOffsets : {}

		return {
			seq: this.nextEventId - 1,
			topics: this.dispatcher.getPatterns(),
			responders: this.rpc.getTopics(),
			offsets,
			historyCount: this.log.all().length,
			deadLetterCount: this.dispatcher.getDeadLetters().length,
		}
	}
}

export const events = new EventEngine()
