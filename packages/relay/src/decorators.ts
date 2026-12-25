import { EventEngine, events } from "./engine/event-engine.ts"
import type { EventMeta, OnOptions, RetryOptions } from "./types.ts"

export function On<T = unknown>(pattern: string, optionsOrEngine?: EventEngine | OnOptions) {
	const isEngine = optionsOrEngine instanceof EventEngine
	const engine = isEngine ? optionsOrEngine : (optionsOrEngine?.engine ?? events)
	const consumerOptions = isEngine ? undefined : optionsOrEngine

	return function <This>(
		method: (this: This, payload: T, meta: EventMeta) => void | Promise<void>,
		context: ClassMethodDecoratorContext<This>,
	): void {
		context.addInitializer(function () {
			engine.on<T>(pattern, method.bind(this), consumerOptions)
		})
	}
}

export function Once<T = unknown>(pattern: string, optionsOrEngine?: EventEngine | OnOptions) {
	const isEngine = optionsOrEngine instanceof EventEngine
	const engine = isEngine ? optionsOrEngine : (optionsOrEngine?.engine ?? events)
	const consumerOptions = isEngine ? undefined : optionsOrEngine

	return function <This>(
		method: (this: This, payload: T, meta: EventMeta) => void | Promise<void>,
		context: ClassMethodDecoratorContext<This>,
	): void {
		context.addInitializer(function () {
			engine.once<T>(pattern, method.bind(this), consumerOptions)
		})
	}
}

export function Debounce(waitMs = 100) {
	return function <This, Args extends unknown[], TReturn extends void | Promise<void>>(
		method: (this: This, ...args: Args) => TReturn,
		_context: ClassMethodDecoratorContext<This>,
	): (this: This, ...args: Args) => TReturn {
		const timers = new WeakMap<object, ReturnType<typeof setTimeout>>()

		return function (this: This, ...args: Args): TReturn {
			const key = this as object
			const existing = timers.get(key)
			if (existing) clearTimeout(existing)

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

export function Throttle(waitMs = 100) {
	return function <This, Args extends unknown[], TReturn extends void | Promise<void>>(
		method: (this: This, ...args: Args) => TReturn,
		_context: ClassMethodDecoratorContext<This>,
	): (this: This, ...args: Args) => TReturn {
		const lastRun = new WeakMap<object, number>()

		return function (this: This, ...args: Args): TReturn {
			const key = this as object
			const now = Date.now()
			const prev = lastRun.get(key) ?? 0
			if (now - prev < waitMs) return undefined as TReturn
			lastRun.set(key, now)
			return method.apply(this, args)
		}
	}
}

export function Retry(options: RetryOptions = {}) {
	const {
		attempts = 3,
		delayMs = 100,
		backoff = 2,
		jitterMs = 0,
		retryIf = () => true,
		onRetry,
	} = options

	return function <This, Args extends unknown[], Return>(
		target: (this: This, ...args: Args) => Promise<Return> | Return,
		_context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Promise<Return> | Return>,
	) {
		return async function (this: This, ...args: Args): Promise<Return> {
			let lastError: unknown

			for (let attempt = 0; attempt <= attempts; attempt++) {
				try {
					return await target.apply(this, args)
				} catch (err) {
					lastError = err

					if (attempt >= attempts || !retryIf(err, attempt + 1)) {
						throw err
					}

					const baseDelay = delayMs * Math.pow(backoff, attempt)
					const jitter = jitterMs > 0 ? Math.floor(Math.random() * jitterMs) : 0
					const waitMs = baseDelay + jitter

					onRetry?.(err, attempt + 1, waitMs)
					await new Promise<void>((resolve) => setTimeout(resolve, waitMs))
				}
			}

			throw lastError
		}
	}
}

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
