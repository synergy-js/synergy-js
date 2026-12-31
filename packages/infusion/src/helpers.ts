import { InjectionToken } from "./injection-token.ts"
import {
	INJECTABLE_META,
	type InjectableMetadata,
	type ProviderScope,
} from "./types.ts"

export const getTokenName = (token: unknown): string => {
	if (token instanceof InjectionToken) {
		return `InjectionToken(${token.description})`
	}
	if (typeof token === "function" && token.name) {
		return token.name
	}
	return String(token)
}

export const getInjectableMeta = (token: unknown): InjectableMetadata | undefined => {
	if (typeof token === "function" && INJECTABLE_META in token) {
		return (token as unknown as Record<symbol, InjectableMetadata>)[INJECTABLE_META]
	}
	return undefined
}

export const getInjectableScope = (token: unknown): ProviderScope =>
	getInjectableMeta(token)?.scope ?? "Singleton"
