import { s } from "@synergy-js/codec"
import { type Server } from "bun"
import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { HttpClient, HttpStatusCodes } from "../src/"

let server: Server<undefined>
let lastReceivedHeaders: Headers | null = null
let httpClient: HttpClient

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "localhost",
		routes: {
			"/api/test": {
				GET: () => Response.json({ message: "IT WORKED" }),
			},
			"/api/get-headers": {
				GET: (req) =>
					Response.json({
						success: true,
						clientId: req.headers.get("X-Custom-Client-ID"),
					}),
			},
			"/api/users/:id": {
				GET: (req) => {
					const { id } = req.params
					if (id === "missing") {
						return Response.json(
							{ message: "User not found" },
							{ status: HttpStatusCodes.NOT_FOUND },
						)
					}
					return Response.json({
						id: Number(id),
						email: "alice@example.com",
					})
				},
				POST: async (req) => {
					const body = (await req.json()) as { firstName?: string }
					if (!body.firstName) {
						return Response.json(
							{ error: "firstName is required" },
							{ status: HttpStatusCodes.BAD_REQUEST },
						)
					}
					return Response.json(HttpStatusCodes.CREATED, { status: HttpStatusCodes.CREATED })
				},
			},
			"/api/envelope": {
				GET: () =>
					Response.json({
						success: true,
						data: { version: "1.0.0" },
					}),
			},
			"/api/slow": {
				GET: async () => {
					await Bun.sleep(100)
					return Response.json({ ok: true })
				},
			},
		},
	})

	httpClient = new HttpClient(`http://localhost:${server.port}`)
})

afterAll(async () => {
	await server.stop(true)
})

describe("Httpx", () => {
	it("fetches JSON data and returns Ok<T>", async () => {
		const res = await httpClient.get<{ message: string }>("/api/test")

		expect(res.isOk()).toBe(true)
		expect(res.unwrapOr(null)?.message).toBe("IT WORKED")
	})

	it("posts JSON payload and returns Ok<T>", async () => {
		const user = {
			id: 1,
			firstName: "John",
			lastName: "Smith",
		}

		const res = await httpClient.post<number>("/api/users/1", user)

		expect(res.isOk()).toBe(true)
		expect(res.unwrapOr(0)).toBe(201)
	})

	it("unwraps enveloped payloads via response interceptor", async () => {
		const client = new HttpClient(`http://localhost:${server.port}`)
		client.interceptors.response = (_response, payload: any) => {
			if (payload && typeof payload === "object" && "data" in payload) {
				return payload.data
			}
			return payload
		}

		const res = await client.get<{ version: string }>("/api/envelope")

		expect(res.isOk()).toBe(true)
		expect(res.unwrapOr(null)).toEqual({ version: "1.0.0" })
	})

	it("injects custom headers via request interceptor", async () => {
		lastReceivedHeaders = null
		const client = new HttpClient(`http://localhost:${server.port}`)

		client.interceptors.request = (options) => {
			options.headers = {
				...(options.headers || {}),
				"X-Custom-Client-ID": "api-testing",
			}
			return options
		}

		const res = await client.get<{ success: boolean; clientId: string | null }>("/api/get-headers")

		expect(res.isOk()).toBe(true)
		expect(res.unwrapOr(null)).toEqual({ success: true, clientId: "api-testing" })

	})

	it("validates response bodies at runtime with `@synergy-js/codec`", async () => {
		const UserCodec = s.object({
			id: s.number({ int: true, positive: true }),
			email: s.string({ email: true }),
		})

		const validRes = await httpClient.get("/api/users/42", { codec: UserCodec })
		expect(validRes.isOk()).toBe(true)
		expect(validRes.unwrapOr(null)).toEqual({ id: 42, email: "alice@example.com" })

		const InvalidCodec = s.object({
			id: s.string({ uuid: true }), // server returns numeric `42`, so Codec rejects it
		})

		const invalidRes = await httpClient.get("/api/users/42", { codec: InvalidCodec })
		expect(invalidRes.isErr()).toBe(true)
		if (invalidRes.isErr()) {
			expect(invalidRes.error.code).toBe("HTTP_SCHEMA_ERROR")
		}
	})

	it("returns structured AppError with status and help hint on 404", async () => {
		const res = await httpClient.get("/api/users/missing")

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("HTTP_404")
			expect(res.error.status).toBe(404)
			expect(res.error.message).toContain("User not found")
			expect(res.error.help).toBeDefined()
		}
	})

	it("returns HTTP_TIMEOUT_ERROR when `timeoutMs` is exceeded", async () => {
		const res = await httpClient.get("/api/slow", { timeoutMs: 20 })

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("HTTP_TIMEOUT_ERROR")
		}
	})
})
