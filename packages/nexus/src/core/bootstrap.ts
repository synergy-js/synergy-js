import { createFetchHandler } from "../router/utils.ts"
import { RouteTable } from "../router/route-table.ts"
import {
	ROUTE_DEFINITIONS,
	type BootstrapOptions,
	type FetchHandler,
} from "../types.ts"
import { listen, type ListeningServer } from "./listener.ts"
import { bootstrapLogger, routerLogger, serverLogger } from "./logger.ts"

export interface NexusApp {
	readonly fetch: FetchHandler
	readonly listen: (port?: number) => ListeningServer
}

export const createApp = (options: BootstrapOptions): NexusApp => {
	const router = new RouteTable()

	for (const controller of options.controllers) {
		const defs = controller[ROUTE_DEFINITIONS] ?? []

		for (const def of defs) {
			router.register(def)
		}
	}

	const fetch = createFetchHandler({
		router,
		appInterceptors: options.interceptors ?? [],
		container: options.container,
		createScope: options.createScope,
	})

	bootstrapLogger.info("Booting framework environment runtime.")
	routerLogger.info(`Registered ${router.size} routes.`)

	return {
		fetch,
		listen: (port = options.port ?? 3000) => {
			const instance = listen(port, fetch)
			serverLogger.info(`Listening on http://localhost:${instance.port}`)
			return instance
		},
	}
}

export const bootstrap = (options: BootstrapOptions): ListeningServer => {
	return createApp(options).listen(options.port)
}
