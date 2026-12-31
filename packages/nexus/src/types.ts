import type { Codec } from "@synergy-js/codec"
import type { Infusion, Provider } from "@synergy-js/infusion"
import type { RouteTable } from "./router/route-table.ts"

export type FetchHandler = (request: Request) => Promise<Response> | Response

export const ROUTE_DEFINITIONS: unique symbol = Symbol("nexus:route-definitions")

export interface FetchHandlerOptions {
	router: RouteTable
	appInterceptors?: readonly InterceptorFn[]
	container?: Infusion
	createScope?: (providers?: readonly Provider[]) => RequestScope
}

export interface RequestScope {
	resolve<T>(target: new (...args: any[]) => T): T
	run<R>(fn: () => Promise<R>): Promise<R>
	destroy?(): Promise<void> | void
	[Symbol.asyncDispose]?(): Promise<void>
}

export type Controller = (new (...args: any[]) => object) & {
	readonly [ROUTE_DEFINITIONS]?: readonly RouteDefinition[]
}

export type RouteSegment =
	| { kind: "literal"; value: string }
	| { kind: "param"; name: string }

export type RequestHandler = (request: Request) => Promise<unknown>

export type InterceptorFn = (req: Request, next: RequestHandler) => Promise<unknown> | unknown

export type RouteDecoratorFactory = (
	path?: string,
	options?: MethodRouteOptions,
) => MethodDecoratorFactory

export type MethodDecoratorFactory = <This, Args extends unknown[], Return>(
	originalMethod: (this: This, ...args: Args) => Return,
	context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Return>,
) => void

export interface MethodRouteOptions {
	interceptors?: InterceptorFn[]
	/** Optional `@synergy-js/codec` schema to validate & parse the incoming request body. */
	body?: Codec<any, any>
	/** Optional `@synergy-js/codec` schema to validate & parse query parameters. */
	query?: Codec<any, any>
}

export interface RouteEntry {
	method: string
	path: string
	handlerName: string | symbol
	originalMethod: (...args: unknown[]) => unknown
	interceptors?: InterceptorFn[]
	bodyCodec?: Codec<any, any>
	queryCodec?: Codec<any, any>
}

export type RouteMetadata = { routes?: RouteEntry[] }

export interface RouteDefinition extends RouteEntry {
	segments: readonly RouteSegment[]
	controller: Controller
	providers?: readonly Provider[]
	isRpc?: boolean
}

export interface ControllerRouteOptions {
	interceptors?: InterceptorFn[]
	providers?: readonly Provider[]
}

export interface NexusConfig {
	readonly serverEntry: string
	readonly clientEntry?: string
}

export interface BootstrapOptions {
	readonly controllers: readonly Controller[]
	readonly port?: number
	readonly interceptors?: readonly InterceptorFn[]
	readonly container?: Infusion
	readonly createScope?: (providers?: readonly Provider[]) => RequestScope
}