import {describe, expect, it} from "@rstest/core"
import {s} from "@synergy-js/codec"
import type {Provider} from "@synergy-js/infusion"
import {RouteTable} from "../src/router/route-table.ts"
import {createFetchHandler} from "../src/router/utils.ts"
import type {InterceptorFn, RequestHandler, RequestScope, RouteDefinition} from "../src/types.ts"

const createDefinition = (
	path: string,
	handler: (...args: unknown[]) => unknown,
	options: Partial<RouteDefinition> = {},
): RouteDefinition => {
	const segments = path.split("/").filter(Boolean).map((segment) =>
		segment.startsWith(":")
			? {kind: "param" as const, name: segment.slice(1)}
			: {kind: "literal" as const, value: segment},
	)

	return {
		method: "GET",
		path,
		segments,
		controller: class {},
		handlerName: "handler",
		originalMethod: handler,
		...options,
	}
}

const createRouter = (...definitions: RouteDefinition[]): RouteTable => {
	const router = new RouteTable()
	for (const definition of definitions) {
		router.register(definition)
	}
	return router
}

const responseJson = (response: Response): Promise<unknown> => response.json()

const makeScopeFactory = (onDestroy: () => void = () => {}): {
	createScope: (providers?: readonly Provider[]) => RequestScope
	providersSeen: Array<readonly Provider[] | undefined>
} => {
	const providersSeen: Array<readonly Provider[] | undefined> = []
	return {
		providersSeen,
		createScope: (providers) => {
			providersSeen.push(providers)
			return {
				resolve: (target) => new target(),
				run: (fn) => fn(),
				destroy: onDestroy,
			}
		},
	}
}

describe("createFetchHandler routing and argument parsing", () => {
	it("returns a structured 404 when no method/path route matches", async () => {
		const fetch = createFetchHandler({router: createRouter()})
		const response = await fetch(new Request("http://localhost/missing"))

		expect(response.status).toBe(404)
		expect(await responseJson(response)).toMatchObject({
			error: {code: "ROUTE_NOT_FOUND"},
		})
	})

	it("passes decoded path parameters and repeated query values to the handler", async () => {
		const definition = createDefinition(
			"/users/:id",
			(id, query) => ({id, query}),
		)
		const fetch = createFetchHandler({router: createRouter(definition)})
		const response = await fetch(
			new Request("http://localhost/users/a%20b?tag=one&tag=two&active=true"),
		)

		expect(await responseJson(response)).toEqual({
			id: "a b",
			query: {tag: ["one", "two"], active: "true"},
		})
	})

	it("passes JSON request bodies after path parameters", async () => {
		const definition = createDefinition(
			"/users/:id",
			(id, body) => ({id, body}),
			{method: "POST"},
		)
		const fetch = createFetchHandler({router: createRouter(definition)})
		const response = await fetch(
			new Request("http://localhost/users/7", {
				method: "POST",
				headers: {"content-type": "application/json"},
				body: JSON.stringify({name: "Ada"}),
			}),
		)

		expect(await responseJson(response)).toEqual({
			id: "7",
			body: {name: "Ada"},
		})
	})

	it("decodes query and JSON body values with their configured codecs", async () => {
		const getDefinition = createDefinition(
			"/search",
			(query) => query,
			{
				queryCodec: s.object({page: s.number({coerce: true})}),
			},
		)
		const postDefinition = createDefinition(
			"/users",
			(body) => body,
			{
				method: "POST",
				bodyCodec: s.object({name: s.string({trim: true})}),
			},
		)
		const fetch = createFetchHandler({
			router: createRouter(getDefinition, postDefinition),
		})

		const queryResponse = await fetch(
			new Request("http://localhost/search?page=3"),
		)
		expect(await responseJson(queryResponse)).toEqual({page: 3})

		const bodyResponse = await fetch(
			new Request("http://localhost/users", {
				method: "POST",
				headers: {"content-type": "application/json"},
				body: JSON.stringify({name: " Ada "}),
			}),
		)
		expect(await responseJson(bodyResponse)).toEqual({name: "Ada"})
	})

	it("returns client errors for malformed JSON and invalid codec input", async () => {
		const definition = createDefinition(
			"/users",
			(body) => body,
			{
				method: "POST",
				bodyCodec: s.object({name: s.string()}),
			},
		)
		const fetch = createFetchHandler({router: createRouter(definition)})

		const malformed = await fetch(new Request("http://localhost/users", {
			method: "POST",
			headers: {"content-type": "application/json"},
			body: "{",
		}))
		expect(malformed.status).toBe(400)
		expect(await responseJson(malformed)).toMatchObject({
			error: {code: "INVALID_JSON_BODY"},
		})

		const invalid = await fetch(new Request("http://localhost/users", {
			method: "POST",
			headers: {"content-type": "application/json"},
			body: JSON.stringify({name: 1}),
		}))
		expect(invalid.status).toBe(400)
		expect(await responseJson(invalid)).toMatchObject({
			error: {code: "INVALID_REQUEST_BODY"},
		})
	})

	it("parses URL-encoded form submissions", async () => {
		const definition = createDefinition(
			"/users",
			async (form) => ({name: (form as FormData).get("name")}),
			{method: "POST"},
		)
		const fetch = createFetchHandler({router: createRouter(definition)})
		const response = await fetch(new Request("http://localhost/users", {
			method: "POST",
			headers: {"content-type": "application/x-www-form-urlencoded"},
			body: "name=Ada",
		}))

		expect(await responseJson(response)).toEqual({name: "Ada"})
	})
})

describe("createFetchHandler execution", () => {
	it("runs interceptors in global, controller, method order and unwinds in reverse", async () => {
		const events: string[] = []
		const interceptor = (name: string): InterceptorFn => async (
			request: Request,
			next: RequestHandler,
		) => {
			events.push(`${name}:before`)
			const result = await next(request)
			events.push(`${name}:after`)
			return result
		}
		const definition = createDefinition(
			"/",
			() => {
				events.push("handler")
				return {ok: true}
			},
			{interceptors: [interceptor("controller"), interceptor("method")]},
		)
		const fetch = createFetchHandler({
			router: createRouter(definition),
			appInterceptors: [interceptor("global")],
		})

		await fetch(new Request("http://localhost/"))

		expect(events).toEqual([
			"global:before",
			"controller:before",
			"method:before",
			"handler",
			"method:after",
			"controller:after",
			"global:after",
		])
	})

	it("allows an interceptor to short-circuit without invoking the route", async () => {
		let invoked = false
		const definition = createDefinition("/", () => {
			invoked = true
			return "handler"
		})
		const fetch = createFetchHandler({
			router: createRouter(definition),
			appInterceptors: [async () => "blocked"],
		})

		const response = await fetch(new Request("http://localhost/"))

		expect(response.status).toBe(200)
		expect(await response.text()).toBe("blocked")
		expect(invoked).toBe(false)
	})

	it("passes route providers to a request scope and destroys it after handling", async () => {
		let destroyed = 0
		class RouteProvider {}
		const providers = [RouteProvider]
		const definition = createDefinition("/", () => "ok", {providers})
		const scope = makeScopeFactory(() => destroyed++)
		const fetch = createFetchHandler({
			router: createRouter(definition),
			createScope: scope.createScope,
		})

		await fetch(new Request("http://localhost/"))

		expect(scope.providersSeen).toEqual([providers])
		expect(destroyed).toBe(1)
	})

	it("maps thrown route errors to an internal server error response and still destroys scope", async () => {
		let destroyed = 0
		const definition = createDefinition("/", () => {
			throw new Error("route failed")
		})
		const scope = makeScopeFactory(() => destroyed++)
		const fetch = createFetchHandler({
			router: createRouter(definition),
			createScope: scope.createScope,
		})
		const originalConsoleError = console.error
		console.error = () => {}

		try {
			const response = await fetch(new Request("http://localhost/"))

			expect(response.status).toBe(500)
			expect(await responseJson(response)).toMatchObject({
				error: {code: "INTERNAL_SERVER_ERROR", message: "route failed"},
			})
			expect(destroyed).toBe(1)
		} finally {
			console.error = originalConsoleError
		}
	})
})

describe("response conversion", () => {
	it("preserves Response values and serializes ordinary outputs", async () => {
		const routes = createRouter(
			createDefinition("/json", () => ({ok: true})),
			createDefinition("/text", () => "hello"),
			createDefinition("/empty", () => null),
			createDefinition("/response", () => new Response("custom", {status: 201})),
		)
		const fetch = createFetchHandler({router: routes})

		const json = await fetch(new Request("http://localhost/json"))
		expect(json.headers.get("content-type")).toContain("application/json")
		expect(await responseJson(json)).toEqual({ok: true})

		const text = await fetch(new Request("http://localhost/text"))
		expect(text.headers.get("content-type")).toContain("text/plain")
		expect(await text.text()).toBe("hello")

		const empty = await fetch(new Request("http://localhost/empty"))
		expect(empty.status).toBe(204)

		const custom = await fetch(new Request("http://localhost/response"))
		expect(custom.status).toBe(201)
		expect(await custom.text()).toBe("custom")
	})
})
