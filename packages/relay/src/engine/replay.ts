import { RingBuffer } from "../ring-buffer.ts"
import type { ConsumerOptions, OffsetStore, ReplayFilter, StoredEvent } from "../types.ts"
import type { Dispatcher, Subscription } from "./dispatcher.ts"
import { patternToRegex } from "./matcher.ts"

export class ReplayLog {
	private readonly history: RingBuffer<StoredEvent>

	constructor(
		historySize = 500,
		private readonly offsets: OffsetStore,
	) {
		this.history = new RingBuffer(historySize)
	}

	record(event: StoredEvent): void {
		this.history.push(event)
	}

	query<T = unknown>(filter: ReplayFilter = {}): Array<StoredEvent<T>> {
		const regex = filter.event ? patternToRegex(filter.event) : null
		const sinceId = filter.sinceId ?? 0

		let matches = this.history.filter(
			(e) => e.meta.id > sinceId && (!regex || regex.test(e.meta.event)),
		) as Array<StoredEvent<T>>

		if (filter.limit !== undefined && filter.limit >= 0) {
			matches = filter.limit === 0 ? [] : matches.slice(-filter.limit)
		}

		return matches
	}

	all(): StoredEvent[] {
		return this.history.toArray()
	}

	clear(): void {
		this.history.clear()
	}

	async catchUp(
		sub: Subscription,
		dispatcher: Dispatcher,
		options: ConsumerOptions,
	): Promise<void> {
		const sinceId = options.fromBeginning
			? 0
			: sub.group
				? await this.offsets.get(sub.group)
				: 0

		const past = this.history.filter(
			(e) => e.meta.id > sinceId && sub.regex.test(e.meta.event),
		)

		for (const event of past) {
			if (!dispatcher.has(sub.id)) break
			await dispatcher.invoke(sub, {
				payload: event.payload,
				meta: { ...event.meta, replayed: true },
			})
		}
	}
}
