import { afterEach, describe, expect, it } from "@rstest/core"
import { HttpClient } from "@synergy-js/httpx"
import { createClient } from "../src/index.ts"

class UsersController {
	health(): string {
		return "ok"
	}

	getUser(id: string): { id: string } {
		return { id }
	}

	createUser(user: { name: string }): { id: string; name: string } {
		return { id: "1", ...user }
	}

	empty(): void {
		return undefined
	}

	fail(): never {
		throw new Error("boom")
	}
}

const createFetchMock = (
	implementation: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) => {
	const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = []
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		calls.push({ input, init })
		return implementation(input, init)
	}) as typeof globalThis.fetch
	return { fetch, calls }
}

const originalFetch = globalThis.fetch

afterEach(() => {
	globalThis.fetch = originalFetch
})

describe("createClient (HttpX integration)", () => {
	it("sends RPC calls via HttpX with base URL, async headers, and JSON array args", async () => {
		const mock = createFetchMock(async () => Response.json({ id: "42", name: "Ada" }))
		globalThis.fetch = mock.fetch

		const client = createClient<{ users: typeof UsersController }>({
			baseUrl: "https://api.example.test",
			headers: async () => ({ Authorization: "Bearer token" }),
		})

		const user = await client.users.createUser({ name: "Ada" })

		expect(user).toEqual({ id: "42", name: "Ada" })
		expect(mock.calls).toHaveLength(1)
		expect(String(mock.calls[0]!.input)).toBe("https://api.example.test/_rpc/users/createUser")
		const headers = new Headers(mock.calls[0]!.init?.headers)
		expect(mock.calls[0]!.init?.method).toBe("POST")
		expect(headers.get("content-type")).toBe("application/json")
		expect(headers.get("authorization")).toBe("Bearer token")
		expect(mock.calls[0]!.init?.body).toBe(JSON.stringify([{ name: "Ada" }]))
	})

	it("omits body and content-type when called without arguments", async () => {
		const mock = createFetchMock(async () => Response.json("done"))
		globalThis.fetch = mock.fetch

		const client = createClient<{ users: typeof UsersController }>({ baseUrl: "https://api.example.test" })
		const result = await client.users.health()

		expect(result).toBe("done")
		expect(mock.calls).toHaveLength(1)
		const headers = new Headers(mock.calls[0]!.init?.headers)
		expect(headers.get("content-type")).toBeNull()
		expect(mock.calls[0]!.init?.body).toBeUndefined()
	})

	it("returns undefined for 204 responses (HttpX no-content handling)", async () => {
		globalThis.fetch = createFetchMock(async () => new Response(null, { status: 204 })).fetch
		const client = createClient<{ users: typeof UsersController }>({ baseUrl: "https://api.example.test" })

		expect(await client.users.empty()).toBeUndefined()
	})

	it("uses a provided HttpClient instance (including its baseUrl/interceptors)", async () => {
		const mock = createFetchMock(async () => Response.json({ id: "7" }))
		globalThis.fetch = mock.fetch
		const http = new HttpClient("https://custom.example.test")
		http.interceptors.request = (options) => ({
			...options,
			headers: { ...(options.headers as Record<string, string>), "X-Trace": "1" },
		})

		const client = createClient<{ users: typeof UsersController }>({ client: http })
		const result = await client.users.getUser("7")

		expect(result).toEqual({ id: "7" })
		expect(String(mock.calls[0]!.input)).toBe("https://custom.example.test/_rpc/users/getUser")
		expect(new Headers(mock.calls[0]!.init?.headers).get("x-trace")).toBe("1")
	})

	it("reports HttpX AppError status/message and throws the message on HTTP errors", async () => {
		globalThis.fetch = createFetchMock(async () =>
			new Response(JSON.stringify({ message: "not authorized" }), {
				status: 403,
				headers: { "content-type": "application/json" },
			}),
		).fetch
		const errors: Array<[number, string]> = []
		const client = createClient<{ users: typeof UsersController }>({
			baseUrl: "https://api.example.test",
			onError: (status, message) => errors.push([status, message]),
		})

		await expect(client.users.getUser("1")).rejects.toThrow("not authorized")
		expect(errors).toHaveLength(1)
		expect(errors[0]![0]).toBe(403)
		expect(errors[0]![1]).toContain("not authorized")
	})

	it("reports status 0 for network failures", async () => {
		globalThis.fetch = createFetchMock(async () => {
			throw new TypeError("fetch failed")
		}).fetch
		const errors: Array<[number, string]> = []
		const client = createClient<{ users: typeof UsersController }>({
			baseUrl: "https://api.example.test",
			onError: (status, message) => errors.push([status, message]),
		})

		await expect(client.users.health()).rejects.toThrow("Network request failed")
		expect(errors).toHaveLength(1)
		expect(errors[0]![0]).toBe(0)
		expect(errors[0]![1]).toContain("Network request failed")
	})

	it("does not treat proxy inspection properties as route calls", () => {
		const client = createClient<{ users: typeof UsersController }>()

		expect(Reflect.get(client, "then")).toBeUndefined()
		expect(Reflect.get(client.users, "toJSON")).toBeUndefined()
	})
})

describe("createClient against Nexus RPC server", () => {
	it("round-trips through a real Nexus fetch handler (args, return values, void)", async () => {
		const { RouteTable } = await import("../src/router/route-table.ts")
		const { createFetchHandler } = await import("../src/router/utils.ts")

		const controller = new UsersController()
		const router = new RouteTable()
		const makeRpcRoute = (name: keyof UsersController & string) => {
			const path = `/_rpc/users/${name}`
			const segments = path.split("/").filter(Boolean).map((value) => ({ kind: "literal" as const, value }))
			return {
				method: "POST",
				path,
				segments,
				controller: UsersController,
				handlerName: name,
				originalMethod: (...args: unknown[]) => (controller as any)[name](...args),
				isRpc: true,
			}
		}

		for (const name of ["health", "getUser", "createUser", "empty", "fail"] as const) {
			router.register(makeRpcRoute(name))
		}

		const fetchHandler = createFetchHandler({ router })
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
			fetchHandler(new Request(input, init))) as typeof globalThis.fetch

		const client = createClient<{ users: typeof UsersController }>({ baseUrl: "http://nexus.local" })

		expect(await client.users.health()).toBe("ok")
		expect(await client.users.getUser("42")).toEqual({ id: "42" })
		expect(await client.users.createUser({ name: "Ada" })).toEqual({ id: "1", name: "Ada" })
		expect(await client.users.empty()).toBeUndefined()

		const errors: Array<[number, string]> = []
		const failing = createClient<{ users: typeof UsersController }>({
			baseUrl: "http://nexus.local",
			onError: (status, message) => errors.push([status, message]),
		})
		await expect(failing.users.fail()).rejects.toThrow()
		expect(errors[0]![0]).toBe(500)
		expect(errors[0]![1]).toContain("boom")
	})
})
