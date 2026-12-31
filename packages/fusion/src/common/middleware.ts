import {jsonError, useDevServerFnHandler} from "./rpc.ts"
import {DEFAULT_RPC_ROUTE, type MiddlewareServer} from "./types.ts"

import { json } from "node:stream/consumers"

export const useServerFnMiddleware = <T extends MiddlewareServer>(
	middleware: T,
): T => {
	middleware.use(async (req, res, next) => {
		if (!req.url || !req.url.startsWith(DEFAULT_RPC_ROUTE)) {
			return next()
		}

		const parsedUrl = new URL(req.url, "http://localhost")
		if (parsedUrl.pathname !== DEFAULT_RPC_ROUTE) {
			return next()
		}

		const filePath = parsedUrl.searchParams.get("file")
		const targetMethod = parsedUrl.searchParams.get("method")

		const rpcRes =
			req.method !== "POST"
				? jsonError(405, "METHOD_NOT_ALLOWED", "RPC requests must use POST.")
				: !filePath || !targetMethod
					? jsonError(400, "MISSING_RPC_PARAMS", "Missing required 'file' or 'method' query parameters.")
					: await useDevServerFnHandler(json(req), filePath, targetMethod)

		res.writeHead(rpcRes.status, { "Content-Type": rpcRes.contentType })
		res.end(rpcRes.body)
	})

	return middleware
}
