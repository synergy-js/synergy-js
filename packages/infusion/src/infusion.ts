import { Scope, syncGuard } from "@synergy-js/sentinel"
import { trySync, type AppError, type Result } from "@synergy-js/verdict"
import {
	asyncContext,
	getActiveSyncContainer,
	setActiveSyncContainer,
	setRootContainer,
} from "./context.ts"
import { getInjectableMeta, getInjectableScope, getTokenName } from "./helpers.ts"
import { InjectionToken, type ProviderToken } from "./injection-token.ts"
import type { InjectOptions, OnDestroy, Provider, TokenType } from "./types.ts"

export class Infusion implements AsyncDisposable {
	private _scopedCache = new Map<unknown, unknown>()
	private _providers = new Map<unknown, Provider[]>()
	private _resolving = new Set<unknown>()
	private readonly _scope = new Scope({ name: "infusion" })
	private readonly _parent?: Infusion

	constructor(parent?: Infusion) {
		this._parent = parent
	}

	/** Create an isolated child container (e.g., per-request or per-component tree). */
	public createChild(providers?: readonly Provider[]): Infusion {
		const child = new Infusion(this)
		if (providers?.length) {
			child.register(providers)
		}
		return child
	}

	/** Register providers into this container scope. */
	public register(providers: readonly Provider[]): this {
		for (const provider of providers) {
			const token = typeof provider === "function" ? provider : provider.provide
			const isMulti = typeof provider === "object" && "multi" in provider && Boolean(provider.multi)

			if (isMulti) {
				const existing = this._providers.get(token) ?? []
				existing.push(provider)
				this._providers.set(token, existing)
			} else {
				this._providers.set(token, [provider])
			}
		}
		return this
	}

	/** Run a synchronous callback with this container active for `inject()`. */
	public start<R>(fn: () => R): R {
		const prev = getActiveSyncContainer()
		setActiveSyncContainer(this)
		using _restore = syncGuard(prev, (p) => {
			setActiveSyncContainer(p)
		})
		return fn()
	}

	/** Run an async callback with this container bound across `await` boundaries via `AsyncLocalStorage`. */
	public runAsync<R>(fn: () => Promise<R>): Promise<R> {
		if (!asyncContext) {
			throw new Error("[Dependency Injection] Async context is unavailable in this runtime.")
		}
		return asyncContext.run(this, fn)
	}

	/** Dispose this container scope in LIFO order via `@synergy-js/sentinel`'s `Scope`. */
	public async destroy(): Promise<void> {
		await this._scope.drop()
		this._scopedCache.clear()
		this._providers.clear()
		this._resolving.clear()
	}

	public async [Symbol.asyncDispose](): Promise<void> {
		await this.destroy()
	}

	/** Safe Verdict wrapper around `get()` returning `Result<T, AppError>` instead of throwing. */
	public tryGet<T>(token: ProviderToken<T>, options?: InjectOptions): Result<T, AppError> {
		return trySync(() => this.get(token, options), "DI_RESOLUTION_ERROR").mapErr((e) => {
			const msg = e.cause instanceof Error ? e.cause.message : e.message
			const isCircular = msg.includes("Circular dependency")
			const isNoParent = msg.includes("No parent container")
			return {
				code: isCircular ? "DI_CIRCULAR_DEPENDENCY" : isNoParent ? "DI_NO_PARENT" : "DI_MISSING_PROVIDER",
				message: msg,
				context: { token: getTokenName(token), ...(options && { options }) },
				cause: e.cause,
				help: isCircular
					? "break the cycle by injecting lazily or extracting shared state into a third service"
					: isNoParent
						? "remove `{ skipSelf: true }` or resolve from a child container created via `createChild()`"
						: `register \`${getTokenName(token)}\` via \`container.register([...])\` or decorate the class with \`@Service()\``,
			}
		})
	}

	/** Resolve a token from this container or its parent hierarchy. */
	public get<T>(token: ProviderToken<T>): T
	public get<T>(token: ProviderToken<T>, options: InjectOptions & { optional: true }): T | null
	public get<T>(token: ProviderToken<T>, options?: InjectOptions): T
	public get<T>(token: ProviderToken<T>, options?: InjectOptions): T | null {
		if (options?.skipSelf) {
			if (!this._parent) {
				if (options.optional) return null
				throw new Error(`[Dependency Injection] No parent container for @SkipSelf ${getTokenName(token)}.`)
			}
			return this._parent.get(token, { ...options, skipSelf: false }) as T | null
		}

		if (this._scopedCache.has(token)) {
			return this._scopedCache.get(token) as T
		}

		const registered = this._providers.get(token)
		if (registered && registered.length > 0) {
			const isMulti =
				registered.length > 1 ||
				(typeof registered[0] === "object" && "multi" in registered[0] && Boolean(registered[0].multi))

			if (isMulti) {
				const instances = registered.map((p) => this._instantiate<unknown>(token, p, true))
				this._scopedCache.set(token, instances)
				return instances as T
			}

			const provider = registered[0]!
			const scope = getInjectableScope(
				typeof provider === "object" && "useClass" in provider ? provider.useClass : token,
			)
			const trackLifetime = scope !== "Transient"
			const instance = this._instantiate<T>(token, provider, trackLifetime)

			if (trackLifetime) {
				this._scopedCache.set(token, instance)
			}
			return instance
		}

		if (!options?.self && this._parent) {
			let parent: Infusion | undefined = this._parent
			while (parent) {
				if (parent._scopedCache.has(token)) {
					return parent._scopedCache.get(token) as T
				}
				if (parent._providers.has(token)) {
					return parent.get(token, { ...options, self: true })
				}
				parent = parent._parent
			}
		}

		if (typeof token === "function") {
			const meta = getInjectableMeta(token)

			if (meta?.autoProvided === false) {
				if (options?.optional) return null
				throw new Error(`[Dependency Injection] No provider found for ${getTokenName(token)}.`)
			}

			const scope = meta?.scope ?? "Singleton"
			const rootTarget = scope === "Singleton" ? this._getRoot() : this

			if (rootTarget !== this && rootTarget._scopedCache.has(token)) {
				return rootTarget._scopedCache.get(token) as T
			}

			const provider: Provider = meta?.factory
				? { provide: token as ProviderToken<T>, useFactory: meta.factory as () => T }
				: (token as TokenType<T>)

			const trackLifetime = scope !== "Transient"
			const instance = rootTarget._instantiate<T>(token, provider, trackLifetime)
			if (trackLifetime) {
				rootTarget._scopedCache.set(token, instance)
			}
			return instance
		}

		if (token instanceof InjectionToken) {
			const res = trySync(() => {
				const instance = this.start(() => token.resolveFallback())
				this._trackCleanup(token, instance)
				this._scopedCache.set(token, instance)
				return instance
			})
			if (res.isOk()) return res.value
			if (options?.optional) return null
			throw res.error.cause
		}

		if (options?.optional) {
			return null
		}
		throw new Error(`[Dependency Injection] No provider found for ${getTokenName(token)}.`)
	}

	public hasCached(token: ProviderToken<unknown>): boolean {
		return this._scopedCache.has(token)
	}

	private _trackCleanup(token: unknown, instance: unknown): void {
		if (typeof instance !== "object" || instance === null) return

		if ("onDestroy" in instance && typeof (instance as OnDestroy).onDestroy === "function") {
			this._scope.defer(() => (instance as OnDestroy).onDestroy(), getTokenName(token))
			return
		}
		if (
			(Symbol.asyncDispose in instance &&
				typeof (instance as AsyncDisposable)[Symbol.asyncDispose] === "function") ||
			(Symbol.dispose in instance &&
				typeof (instance as Disposable)[Symbol.dispose] === "function")
		) {
			this._scope.own(instance as Disposable | AsyncDisposable, getTokenName(token))
		}
	}

	private _getRoot(): Infusion {
		let current: Infusion = this
		while (current._parent) {
			current = current._parent
		}
		return current
	}

	private _instantiate<T>(token: unknown, provider: Provider, trackLifetime: boolean): T {
		if (this._resolving.has(token)) {
			const chain = [...this._resolving, token].map(getTokenName).join(" -> ")
			throw new Error(`[Dependency Injection] Circular dependency detected: ${chain}`)
		}

		this._resolving.add(token)
		using _cleanup = syncGuard(token, (t) => {
			this._resolving.delete(t)
		})

		const instance = this.start(() => {
			if (typeof provider === "function") {
				const Ctor = provider as TokenType<T>
				return new Ctor()
			}
			if ("useValue" in provider) {
				return provider.useValue as T
			}
			if ("useFactory" in provider) {
				return provider.useFactory() as T
			}
			if ("useClass" in provider) {
				const Ctor = provider.useClass as TokenType<T>
				return new Ctor()
			}
			throw new Error(`[Dependency Injection] Invalid provider configuration for ${getTokenName(token)}.`)
		})

		if (trackLifetime) {
			this._trackCleanup(token, instance)
		}

		return instance
	}
}

setRootContainer(new Infusion())
