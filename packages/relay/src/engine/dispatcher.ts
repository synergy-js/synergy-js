import { RingBuffer } from "../ring-buffer.ts"
import type {
	ConsumerOptions,
	DeadLetterEntry,
	EventHandler,
	OffsetStore,
	StoredEvent,
} from "../types.ts"
import { patternToRegex } from "./matcher.ts"

import { tryAsync } from "@synergy-js/verdict"

export interface Subscription {
	id: number
	pattern: string
	regex: RegExp
	handler: EventHandler<any>
	group?: string
	priority: number
	once: boolean
}

export class Dispatcher {
	private readonly subscriptions = new Map<number, Subscription>()
	private readonly deadLetters: RingBuffer<DeadLetterEntry>
	private nextSubId = 1

	constructor(
		private readonly offsets: OffsetStore,
		deadLetterSize = 100,
		private readonly onUnhandledError?: (entry: DeadLetterEntry) => void,
	) {
		this.deadLetters = new RingBuffer(deadLetterSize)
	}

	add<T>(
		pattern: string,
		handler: EventHandler<T>,
		options: ConsumerOptions = {},
		once = false,
	): { sub: Subscription; unsubscribe: () => void } {
		const id = this.nextSubId++
		const sub: Subscription = {
			id,
			pattern,
			regex: patternToRegex(pattern),
			handler,
			group: options.group,
			priority: options.priority ?? 0,
			once,
		}

		this.subscriptions.set(id, sub)
		return {
			sub,
			unsubscribe: () => {
				this.subscriptions.delete(id)
			},
		}
	}

	has(id: number): boolean {
		return this.subscriptions.has(id)
	}

	async dispatch(event: StoredEvent): Promise<void> {
		const matched = Array.from(this.subscriptions.values())
			.filter((sub) => sub.regex.test(event.meta.event))
			.sort((a, b) => b.priority - a.priority)

		for (const sub of matched) {
			if (sub.group) {
				const committed = await this.offsets.get(sub.group)
				if (event.meta.id <= committed) continue
			}

			await this.invoke(sub, event)

			if (sub.once) {
				this.subscriptions.delete(sub.id)
			}
		}
	}

	async invoke(sub: Subscription, event: StoredEvent): Promise<void> {
		const res = await tryAsync(
			async () => sub.handler(event.payload, event.meta),
			"EVENT_HANDLER_ERROR",
		)

		if (res.isOk()) {
			if (sub.group) {
				await this.offsets.set(sub.group, event.meta.id)
			}
			return
		}

		const entry: DeadLetterEntry = {
			originalMeta: event.meta,
			payload: event.payload,
			error: res.error,
			handler: sub.group ?? sub.pattern,
			failedAt: Date.now(),
		}
		this.deadLetters.push(entry)
		this.onUnhandledError?.(entry)
	}

	getDeadLetters(): DeadLetterEntry[] {
		return this.deadLetters.toArray()
	}

	clearDeadLetters(): void {
		this.deadLetters.clear()
	}

	getPatterns(): string[] {
		return Array.from(new Set(Array.from(this.subscriptions.values()).map((s) => s.pattern)))
	}
}
