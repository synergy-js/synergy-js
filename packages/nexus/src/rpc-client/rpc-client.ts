import { HttpClient } from "@synergy-js/httpx"
import type { AppError } from "@synergy-js/verdict"
import type { ClientOptions, RpcClient } from "./types.ts"

/**
 * Creates a typed RPC proxy client for Nexus routes.
 *
 * Calls are sent as `POST /_rpc/<resource>/<method>` with a JSON array body
 * containing the method arguments, matching Nexus RPC route conventions.
 */
export const createClient = <TRoutes extends Record<string, new (...args: any[]) => any>>(
	options: ClientOptions = {},
): RpcClient<TRoutes> => {
	const { baseUrl = "", headers: getHeaders, client, onError } = options
	const http = client ?? new HttpClient(baseUrl)

	return new Proxy({} as RpcClient<TRoutes>, {
		get(_, routePrefix: string) {
			if (typeof routePrefix === "symbol" || routePrefix === "then" || routePrefix === "toJSON") {
				return undefined
			}

			return new Proxy(
				{},
				{
					get(_, methodName: string) {
						if (typeof methodName === "symbol" || methodName === "then" || methodName === "toJSON") {
							return undefined
						}

						return async (...args: unknown[]) => {
							const extraHeaders = getHeaders ? await getHeaders() : {}
							const hasArgs = args.length > 0
							const res = await http.request(`/_rpc/${routePrefix}/${methodName}`, {
								method: "POST",
								headers: {
									...(hasArgs ? { "Content-Type": "application/json" } : {}),
									...extraHeaders,
								},
								...(hasArgs ? { body: JSON.stringify(args) } : {}),
							})

							if (res.isErr()) {
								const error: AppError = res.error
								const body = error.context?.body as Record<string, unknown> | undefined
								const nested = body?.error as Record<string, unknown> | string | undefined
								const serverMessage =
									(typeof nested === "object" && nested !== null && typeof nested.message === "string"
										? nested.message
										: undefined) ??
									(typeof body?.message === "string" ? body.message : undefined) ??
									(typeof nested === "string" ? nested : undefined)
								const message = serverMessage ?? error.message
								onError?.(error.status ?? 0, message)
								throw new Error(message)
							}

							return res.value
						}
					},
				},
			)
		},
	})
}
