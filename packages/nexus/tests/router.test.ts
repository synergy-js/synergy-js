import {describe, expect, it} from "@rstest/core"
import {ROUTE_DEFINITIONS} from "../src/types.ts"
import {Get, Route} from "../src/router/route.ts"
import {RouteTable} from "../src/router/route-table.ts"
import {compilePath, joinPaths} from "../src/router/utils.ts"
import type {RouteDefinition} from "../src/types.ts"

const createDefinition = (
	method: string,
	path: string,
): RouteDefinition => {
	const {segments} = compilePath(path)

	return {
		method,
		path,
		segments,
		controller: class {},
		handlerName: "handler",
		originalMethod: () => undefined,
	}
}

describe("route path utilities", () => {
	it("joins controller and method paths without duplicate slashes", () => {
		expect(joinPaths("/users/", "//:id/")).toBe("/users/:id")
		expect(joinPaths("/", "/")).toBe("/")
	})

	it("compiles static and named parameter segments", () => {
		expect(compilePath("/users/:userId/posts/:post_id")).toEqual({
			segments: [
				{kind: "literal", value: "users"},
				{kind: "param", name: "userId"},
				{kind: "literal", value: "posts"},
				{kind: "param", name: "post_id"},
			],
		})
	})

	it("decodes encoded static segments and rejects malformed route definitions", () => {
		expect(compilePath("/files/a%20b").segments[1]).toEqual({
			kind: "literal",
			value: "a b",
		})
		expect(() => compilePath("/users/:id/:id")).toThrow("Duplicate route parameter")
		expect(() => compilePath("/users/:1id")).toThrow("Invalid route parameter")
		expect(() => compilePath("/files/%E0%A4%A")).toThrow("Invalid encoded path segment")
	})
})

describe("RouteTable", () => {
	it("matches methods and captures decoded parameters in route order", () => {
		const router = new RouteTable()
		router.register(createDefinition("get", "/users/:userId"))

		const match = router.match("GET", "/users/ada%20lovelace")

		expect(router.size).toBe(1)
		expect(match?.route.path).toBe("/users/:userId")
		expect(match?.values).toEqual(["ada lovelace"])
		expect(router.match("POST", "/users/42")).toBeNull()
	})

	it("prefers a static route over a parameter route regardless of registration order", () => {
		const router = new RouteTable()
		router.register(createDefinition("GET", "/users/:id"))
		router.register(createDefinition("GET", "/users/new"))

		expect(router.match("GET", "/users/new")?.route.path).toBe("/users/new")
		expect(router.match("GET", "/users/42")?.route.path).toBe("/users/:id")
	})

	it("matches trailing slashes consistently and rejects malformed encoded paths", () => {
		const router = new RouteTable()
		router.register(createDefinition("GET", "/users"))

		expect(router.match("GET", "/users/")?.route.path).toBe("/users")
		expect(router.match("GET", "/users/%E0%A4%A")).toBeNull()
		expect(router.match("GET", "/users/extra")).toBeNull()
	})

	it("rejects duplicate method and path registrations", () => {
		const router = new RouteTable()
		router.register(createDefinition("GET", "/users/:userId"))

		expect(() => router.register(createDefinition("get", "/users/:userId"))).toThrow(
			"Duplicate route: GET /users/:userId",
		)
		expect(router.size).toBe(1)
	})
})

describe("route decorators", () => {
	it("stores route metadata on the decorated controller", () => {
		@Route("/users")
		class UsersController {
			@Get("/:id")
			byId(id: string) {
				return {id}
			}
		}

		const definitions = (UsersController as typeof UsersController & {
			[ROUTE_DEFINITIONS]: RouteDefinition[]
		})[ROUTE_DEFINITIONS]

		expect(definitions).toHaveLength(1)
		expect(definitions[0]?.method).toBe("GET")
		expect(definitions[0]?.path).toBe("/users/:id")
		expect(definitions[0]?.segments).toContainEqual({kind: "param", name: "id"})
		expect(definitions[0]?.controller).toBe(UsersController)
		expect(definitions[0]?.handlerName).toBe("byId")
	})
})
