import {describe, expect, it} from "bun:test"
import { Readable } from "node:stream"
import type { IncomingMessage, ServerResponse } from "node:http"
import { useServerFnMiddleware } from "../src/common"

const fixturePath = new URL("./fixtures/server-functions.ts", import.meta.url).href

type MiddlewareHandler = (
	request: IncomingMessage,
	response: ServerResponse,
	next: () => void,
) => void | Promise<void>

const createMiddlewareHandler = (): MiddlewareHandler => {
	let registeredHandler: MiddlewareHandler | undefined
	const middleware = {
		use(handler: MiddlewareHandler) {
			registeredHandler = handler
			return middleware
		},
	}
	
	useServerFnMiddleware(middleware as never)
	
	if(!registeredHandler) {
		throw new Error("Fusion middleware handler was not registered")
	}
	
	return registeredHandler
}

const createRequest = (url: string, body = ""): IncomingMessage =>
	Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
		url,
		method: "POST",
		headers: {
			host: "localhost",
			"content-type": "application/json;charset=utf-8",
		},
	}) as IncomingMessage

const createResponse = () => {
	const response = {
		statusCode: 200,
		headers: {} as Record<string, string>,
		body: "",
		writeHead(status: number, headers: Record<string, string>) {
			response.statusCode = status
			response.headers = Object.fromEntries(
				Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
			)
			return response
		},
		end(body = "") {
			response.body = body
			return response
		},
	}
	
	return response
}

describe("Fusion RPC middleware", () => {
	it("executes server functions and bridges the JSON response", async () => {
		const handler = createMiddlewareHandler()
		const request = createRequest(
			`/fusion/rpc?file=${encodeURIComponent(fixturePath)}&method=add`,
			JSON.stringify([2, 3]),
		)
		const response = createResponse()
		
		await handler(request, response as unknown as ServerResponse, () => {
		})
		
		expect(response.statusCode).toBe(200)
		expect(response.headers["content-type"]).toBe("application/json")
		expect(JSON.parse(response.body)).toEqual({result: 5})
	})
	
	it("returns a bad request when routing parameters are missing", async () => {
		const handler = createMiddlewareHandler()
		const response = createResponse()
		
		await handler(
			createRequest("/fusion/rpc?method=add"),
			response as unknown as ServerResponse,
			() => {
			},
		)
		
		expect(response.statusCode).toBe(400)
		expect(response.headers["content-type"]).toBe("application/json")
		expect(JSON.parse(response.body)).toEqual({
			error: {
				code: "MISSING_RPC_PARAMS",
				message: "Missing required 'file' or 'method' query parameters.",
			},
		})
	})
	
	it("passes requests for other routes to the next middleware", async () => {
		const handler = createMiddlewareHandler()
		let nextCalled = false
		
		await handler(
			createRequest("/other"),
			createResponse() as unknown as ServerResponse,
			() => {
				nextCalled = true
			},
		)
		
		expect(nextCalled).toBe(true)
	})

	it("does not intercept URLs that merely share the configured route prefix", async () => {
		const handler = createMiddlewareHandler()
		let nextCalled = false

		await handler(
			createRequest("/fusion/rpc-extra?file=ignored&method=ignored"),
			createResponse() as unknown as ServerResponse,
			() => {
				nextCalled = true
			},
		)

		expect(nextCalled).toBe(true)
	})

	it("rejects non-POST RPC requests with a structured method error", async () => {
		const handler = createMiddlewareHandler()
		const request = Object.assign(
			createRequest(`/fusion/rpc?file=${encodeURIComponent(fixturePath)}&method=add`),
			{method: "GET"},
		)
		const response = createResponse()

		await handler(request, response as unknown as ServerResponse, () => {})

		expect(response.statusCode).toBe(405)
		expect(JSON.parse(response.body)).toEqual({
			error: {
				code: "METHOD_NOT_ALLOWED",
				message: "RPC requests must use POST.",
			},
		})
	})

	it("routes development requests through the Fusion RPC endpoint", async () => {
		const handler = createMiddlewareHandler()
		const request = createRequest(
			`/fusion/rpc?file=${encodeURIComponent(fixturePath)}&method=add`,
			JSON.stringify([4, 5]),
		)
		const response = createResponse()

		await handler(request, response as unknown as ServerResponse, () => {})

		expect(response.statusCode).toBe(200)
		expect(JSON.parse(response.body)).toEqual({result: 9})
	})
})
