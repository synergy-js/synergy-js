import { createServer } from "node:http"
import { Readable } from "node:stream"
import type {FetchHandler} from "../types.ts"

export interface ListeningServer {
	readonly port: number
	readonly close: () => Promise<void> | void
}

export const listen = (
	port: number,
	fetch: FetchHandler,
): ListeningServer => {
	if (typeof Bun !== "undefined") {
		const server = Bun.serve({ port, fetch })
		return {
			port: server.port ?? port,
			close: () => server.stop(true),
		}
	}

	const server = createServer(async (req, res) => {
		const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`
		const hasBody =
			req.method !== "GET" &&
			req.method !== "HEAD" &&
			(req.headers["transfer-encoding"] !== undefined ||
				(req.headers["content-length"] !== undefined && req.headers["content-length"] !== "0"))

		const webReq = new Request(url, {
			method: req.method,
			headers: req.headers as Record<string, string>,
			...(hasBody && { body: Readable.toWeb(req) as unknown as ReadableStream, duplex: "half" }),
		})

		const webRes = await fetch(webReq)
		res.writeHead(webRes.status, Object.fromEntries(webRes.headers))

		if (!webRes.body) {
			res.end()
			return
		}

		// Fast path for buffered JSON/text/HTML responses; stream only when content-length is unknown
		if (webRes.headers.has("content-length")) {
			res.end(Buffer.from(await webRes.arrayBuffer()))
			return
		}

		Readable.fromWeb(webRes.body as never).pipe(res)
	})

	server.listen(port)
	return {
		port,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((err) => (err ? reject(err) : resolve()))
			}),
	}
}
