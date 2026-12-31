import {describe, expect, it} from "@rstest/core"
import {InjectionToken, Infusion, inject} from "@synergy-js/infusion"
import {createApp} from "../src/core/bootstrap.ts"
import {Get, Route} from "../src/router/route.ts"

const testValue = new InjectionToken<string>("nexus-test-value")

@Route("/health")
class HealthController {
	@Get("/")
	check() {
		return {status: "ok"}
	}
}

@Route("/config")
class ConfigController {
	@Get("/")
	read() {
		return {value: inject(testValue)}
	}
}

describe("bootstrap", () => {
	it("registers decorated routes on the app fetch handler", async () => {
		const container = new Infusion()
		try {
			const app = createApp({controllers: [HealthController], container})
			const response = await app.fetch(new Request("http://localhost/health"))

			expect(response.status).toBe(200)
			expect(await response.json()).toEqual({status: "ok"})
			expect((await app.fetch(new Request("http://localhost/missing"))).status).toBe(404)
		} finally {
			await container.destroy()
		}
	})

	it("uses the configured root DI container when resolving controllers", async () => {
		const container = new Infusion()
		container.register([{provide: testValue, useValue: "injected"}])

		try {
			const app = createApp({
				controllers: [ConfigController],
				container,
			})
			const response = await app.fetch(new Request("http://localhost/config"))

			expect(response.status).toBe(200)
			expect(await response.json()).toEqual({value: "injected"})
		} finally {
			await container.destroy()
		}
	})

	it("passes route providers to a supplied request scope factory", async () => {
		class RequestProvider {}
		let resolvedController = false
		let receivedProviders: readonly unknown[] | undefined

		@Route("/scoped", {providers: [RequestProvider]})
		class ScopedController {
			@Get("/")
			read() {
				return "scoped"
			}
		}

		const container = new Infusion()
		const app = createApp({
			controllers: [ScopedController],
			container,
			createScope: (providers) => {
				receivedProviders = providers
				return {
					resolve: (target) => {
						resolvedController = true
						return new target()
					},
					run: (fn) => fn(),
					destroy() {},
				}
			},
		})
		try {
			const response = await app.fetch(new Request("http://localhost/scoped"))

			expect(await response.text()).toBe("scoped")
			expect(receivedProviders).toEqual([RequestProvider])
			expect(resolvedController).toBe(true)
		} finally {
			await container.destroy()
		}
	})
})
