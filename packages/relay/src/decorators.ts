import {EventEngine, events} from "./engine.ts"
import type {EventMeta, OnOptions} from "./types.ts"
import { tryAsync, type RetryOptions } from "@synergy-js/verdict"

/**
 * Subscribes the method to `pattern` (exact or wildcard like "order:*")
 * whenever an instance of the class is constructed.
 * Supports Kafka-style consumer `group` offsets and `fromBeginning` catch-up.
 */
export function On<T = unknown>(pattern: string, optionsOrEngine?: EventEngine | OnOptions) {
	const isEngine = optionsOrEngine instanceof EventEngine
	const engine = isEngine ? optionsOrEngine : (optionsOrEngine?.engine ?? events)
	const consumerOptions = isEngine ? undefined : optionsOrEngine

	return function <This>(
		method: (this: This, payload: T, meta: EventMeta) => void | Promise<void>,
		context: ClassMethodDecoratorContext<This>,
	): void {
		context.addInitializer(function () {
			engine.on(pattern, method.bind(this) as (
				payload: unknown, meta: EventMeta) => void | Promise<void>, consumerOptions,
			)
		})
	}
}

/**
 * Retries an async handler with backoff and optional jitter via `@synergy-js/verdict`.
 * Accepts `(attempts, delayMs)` or a full `RetryOptions` object.
 */
export function Retry(attemptsOrOptions: number | Omit<RetryOptions, "mapError"> = 3, delayMs = 100) {
	const options: Omit<RetryOptions, "mapError"> =
		typeof attemptsOrOptions === "number"
			? { attempts: attemptsOrOptions, delayMs }
			: attemptsOrOptions

	return function <This, Args extends unknown[], Return>(
		method: (this: This, ...args: Args) => Promise<Return>,
		_context: ClassMethodDecoratorContext<This>,
	) {
		return async function (this: This, ...args: Args): Promise<Return> {
			const res = await tryAsync(() => method.apply(this, args), options)
			if (res.isOk()) {
				return res.value
			}
			throw res.error.cause ?? res.error
		}
	}
}

/**
 * Coalesces rapid bursts of events/calls so the handler runs only after `waitMs` of quiet.
 * Replaces RxJS `debounceTime` with a single clean decorator.
 */
export function Debounce(waitMs = 100) {
	return function <This, Args extends unknown[], TReturn extends void | Promise<void>>(
		method: (this: This, ...args: Args) => TReturn,
		_context: ClassMethodDecoratorContext<This>,
	): (this: This, ...args: Args) => TReturn {
		const timers = new WeakMap<object, ReturnType<typeof setTimeout>>()

		return function (this: This, ...args: Args): TReturn {
			const key = this as object
			const existing = timers.get(key)
			if (existing) {
				clearTimeout(existing)
			}

			timers.set(
				key,
				setTimeout(() => {
					timers.delete(key)
					void method.apply(this, args)
				}, waitMs),
			)

			return undefined as TReturn
		}
	}
}


/**
 * Registers the method as a NATS-style RPC responder for `topic`
 * whenever an instance of the class is constructed.
 */
export function Respond<TReq = unknown, TRes = unknown>(
	topic: string,
	engine: EventEngine = events,
) {
	return function <This>(
		method: (this: This, payload: TReq, meta: EventMeta) => TRes | Promise<TRes>,
		context: ClassMethodDecoratorContext<This>,
	): void {
		context.addInitializer(function () {
			engine.respond<TReq, TRes>(topic, method.bind(this))
		})
	}
}