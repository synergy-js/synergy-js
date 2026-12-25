import { tryAsync, type AppError, type Result } from "@synergy-js/verdict"
import type { EventMeta, RequestHandler, RequestOptions } from "../types.ts"

export class RpcBroker {
	private readonly responders = new Map<string, RequestHandler<any, any>>()

	constructor(private readonly defaultTimeoutMs = 5000) {}

	register<TReq = unknown, TRes = unknown>(
		topic: string,
		handler: RequestHandler<TReq, TRes>,
	): () => void {
		this.responders.set(topic, handler)
		return () => {
			if (this.responders.get(topic) === handler) {
				this.responders.delete(topic)
			}
		}
	}

	getTopics(): string[] {
		return Array.from(this.responders.keys())
	}

	async request<TReq = unknown, TRes = unknown>(
		topic: string,
		payload: TReq,
		meta: EventMeta,
		options: RequestOptions = {},
	): Promise<Result<TRes, AppError>> {
		const responder = this.responders.get(topic)
		if (!responder) {
			return tryAsync<TRes>(async () => {
				throw new Error(`No responder registered for topic "${topic}"`)
			})
		}

		const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs

		return tryAsync<TRes>(async () => {
			let timer: ReturnType<typeof setTimeout> | null = null
			try {
				const timeoutPromise = new Promise<never>((_, reject) => {
					timer = setTimeout(() => {
						reject(new Error(`Request to "${topic}" timed out after ${timeoutMs}ms`))
					}, timeoutMs)
				})

				return (await Promise.race([
					Promise.resolve(responder(payload, meta)),
					timeoutPromise,
				])) as TRes
			} finally {
				if (timer) clearTimeout(timer)
			}
		})
	}
}
