import type {AppError} from "@synergy-js/verdict"
import type { EventEngine } from "./engine/event-engine.ts"

export interface EventMeta {
	readonly id: number
	readonly event: string
	readonly timestamp: number
	readonly replayed?: boolean
	readonly correlationId?: string
	readonly causationId?: string
	readonly replyTo?: string
	readonly headers?: Record<string, string>
}

export interface StoredEvent<T = unknown> {
	readonly meta: EventMeta
	readonly payload: T
}

export interface DeadLetterEntry<T = unknown> {
	readonly originalMeta: EventMeta
	readonly payload: T
	readonly error: AppError
	readonly handler?: string
	readonly failedAt: number
}

export type DeadLetterEvent<T = unknown> = DeadLetterEntry<T>

export type EventHandler<T = unknown> = (
	payload: T,
	meta: EventMeta,
) => void | Promise<void>

export type Listener<T = unknown> = EventHandler<T>

export type RequestHandler<TReq = unknown, TRes = unknown> = (
	payload: TReq,
	meta: EventMeta,
) => TRes | Promise<TRes>

export type Responder<TReq = unknown, TRes = unknown> = RequestHandler<TReq, TRes>

export interface ReplayFilter {
	event?: string
	sinceId?: number
	limit?: number
}

export interface ConsumerOptions {
	group?: string
	fromBeginning?: boolean
	priority?: number
}

export interface StreamOptions {
	group?: string
	replay?: boolean
	signal?: AbortSignal
	maxQueueSize?: number
	overflowStrategy?: "drop-oldest" | "drop-newest" | "error"
}

export interface EmitOptions {
	correlationId?: string
	causationId?: string
	replyTo?: string
	headers?: Record<string, string>
}

export interface RequestOptions {
	timeoutMs?: number
	correlationId?: string
	headers?: Record<string, string>
}

export interface OnOptions extends ConsumerOptions {
	engine?: EventEngine
}

export interface RetryOptions {
	attempts?: number
	delayMs?: number
	backoff?: number
	jitterMs?: number
	retryIf?: (error: unknown, attempt: number) => boolean
	onRetry?: (error: unknown, attempt: number, nextDelayMs: number) => void
}

export interface OffsetStore {
	get(group: string): number | Promise<number>
	set(group: string, offset: number): void | Promise<void>
	delete(group: string): void | Promise<void>
	clear?(): void | Promise<void>
	entries?(): Record<string, number> | Promise<Record<string, number>>
}

export interface EngineOptions {
	historySize?: number
	deadLetterSize?: number
	offsetStore?: OffsetStore
	requestTimeoutMs?: number
	onUnhandledError?: (entry: DeadLetterEntry) => void
}

export interface StorageStoreOptions {
	key?: string
	flushIntervalMs?: number
	crossTabSync?: boolean
}

export interface AsyncKeyValueDriver {
	get(key: string): Promise<string | null>
	set(key: string, value: string): Promise<void>
	delete(key: string): Promise<void>
}

export interface EngineStats {
	seq: number
	topics: string[]
	responders: string[]
	offsets: Record<string, number>
	historyCount: number
	deadLetterCount: number
}

export interface StreamSubscription {
	unsubscribe(): void
	readonly closed: boolean
}