import type { EventEngine } from "./engine.ts"

export type Listener<T = unknown> = (payload: T, meta: EventMeta) => void | Promise<void>

export type EventHookMap = Record<string, Listener<any> | Listener<any>[] | undefined>

export type Responder<TReq = unknown, TRes = unknown> = (
	payload: TReq,
	meta: EventMeta,
) => TRes | Promise<TRes>

export interface EventMeta {
	readonly id: number
	readonly event: string
	readonly timestamp: number
	readonly replayed?: boolean
	readonly correlationId?: string
}

export interface StoredEvent<T = unknown> {
	readonly meta: EventMeta
	readonly payload: T
}

export interface DeadLetterEvent<T = unknown> {
	readonly originalMeta: EventMeta
	readonly payload: T
	readonly error: unknown
	readonly failedAt: number
}

export interface ReplayFilter {
	event?: string
	sinceId?: number
	limit?: number
}

export interface ConsumerOptions {
	/** Consumer group ID for automatic offset tracking (Kafka-style) */
	group?: string
	/** Replay missed buffered events from this consumer's last offset on attach */
	fromBeginning?: boolean
}

export interface StreamOptions {
	/** Optional consumer group ID to resume from last offset */
	group?: string
	/** Replay buffered matching events before waiting for live ones */
	replay?: boolean
	/** AbortSignal to close the stream externally */
	signal?: AbortSignal
}

export interface RequestOptions {
	/** Timeout in milliseconds before rejecting (default: 5000ms) */
	timeoutMs?: number
}

export interface OnOptions extends ConsumerOptions {
	/** Optional custom EventEngine instance (defaults to shared `events`) */
	engine?: EventEngine
}


export interface OffsetStore {
	get(group: string): number | undefined
	set(group: string, offset: number): void
	delete?(group: string): void
}

export interface EventEngineOptions {
	maxHistory?: number
	maxDeadLetters?: number
	offsetStore?: OffsetStore
}