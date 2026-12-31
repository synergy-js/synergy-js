import {
	type RouteMetadata,
	type RouteDecoratorFactory,
	type RouteDefinition,
	type ControllerRouteOptions,
	type MethodDecoratorFactory,
	type Controller,
	type MethodRouteOptions,
	ROUTE_DEFINITIONS
} from "../types.ts"

import { compilePath, joinPaths } from "./utils.ts"

/**
 * `Tier 1` — Global interceptors: Passed once to bootstrap({ controllers: [...], interceptors: [globalFn] }) -> forwarded to createFetchHandler({ router, appInterceptors }).
 *
 * `Tier 2 `— `@Route` (controller-level) interceptors: Passed to @Route("/users", { interceptors: [controllerFn] }) -> stored in classInterceptors.
 *
 * `Tier 3` — `@Get / @Post / @Patch / @Delete` (HTTP method-level) interceptors: Passed to @Get("/:id", { interceptors: [methodFn] }) -> stored on each route entry in metadata.routes.
 * @param {string} httpMethod
 * @returns {RouteDecoratorFactory}
 */
function _createRouteDecorator(httpMethod: string): RouteDecoratorFactory {
	return function (path = "/", options?: MethodRouteOptions): MethodDecoratorFactory {
		return function <This, Args extends unknown[], Return>(
			originalMethod: (this: This, ...args: Args) => Return,
			context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Return>,
		): void {
			if (context.kind !== "method") {
				throw new Error(`@${httpMethod} can only be used on class methods.`)
			}

			const metadata = context.metadata as RouteMetadata

			if (!Object.hasOwn(metadata, "routes")) {
				metadata.routes = [...(metadata.routes ?? [])]
			}

			metadata.routes!.push({
				method: httpMethod,
				path,
				handlerName: context.name,
				originalMethod: originalMethod as (...args: unknown[]) => unknown,
				interceptors: options?.interceptors ?? [],
				bodyCodec: options?.body,
				queryCodec: options?.query,
			})
		}
	}
}

export const Get: RouteDecoratorFactory = _createRouteDecorator("GET")

export const Post: RouteDecoratorFactory = _createRouteDecorator("POST")

export const Patch: RouteDecoratorFactory = _createRouteDecorator("PATCH")

export const Delete: RouteDecoratorFactory = _createRouteDecorator("DELETE")

/**
 * Synchronous Stage 3 class decorator.
 * @param basePath
 * @param options
 * @returns {(targetClass: any, context: ClassDecoratorContext) => void}
 * @example
 * ```tsx
 * // Create a route for "/"
 * @Route("/")
 * export class HomePage {
 *      @Get("/")
 *      async home() {
 *          return (<p>Home Page</p>)
 *      }
 *  }
 * ```
 */

export function Route(
	basePath: string,
	options?: ControllerRouteOptions,
): <TClass extends Controller>(targetClass: TClass, context: ClassDecoratorContext<TClass>) => void {
	return function (targetClass, context): void {
		if (context.kind !== "class") {
			throw new TypeError("@Route can only be used to decorate classes")
		}

		const metadata = context.metadata as RouteMetadata | undefined
		const routes = metadata?.routes ?? []
		const classInterceptors = options?.interceptors ?? []
		const providers = options?.providers ?? []

		const definitions: RouteDefinition[] = routes.map((route) => {
			const path = joinPaths(basePath, route.path)
			const { segments } = compilePath(path)

			return {
				method: route.method.toUpperCase(),
				path,
				segments,
				controller: targetClass,
				handlerName: route.handlerName,
				originalMethod: route.originalMethod,
				providers: [...providers],
				bodyCodec: route.bodyCodec,
				queryCodec: route.queryCodec,
				interceptors: [
					...classInterceptors,
					...(route.interceptors ?? []),
				],
			}
		})

		Object.defineProperty(targetClass, ROUTE_DEFINITIONS, {
			value: definitions,
		})
	}
}