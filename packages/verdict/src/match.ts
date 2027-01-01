import { Err } from "./err.ts"
import { Ok } from "./ok.ts"
import type { Result } from "./types.ts"

type DefaultDiscriminant = "tag" | "_tag" | "type" | "kind" | "code"
type DiscriminantOf<T> = Extract<keyof T, DefaultDiscriminant>

type MatchHandlers<T, K extends keyof T> =
	| {
	[V in T[K] & PropertyKey]: (variant: Extract<T, Record<K, V>>) => unknown
}
	| ({
	[V in T[K] & PropertyKey]?: (variant: Extract<T, Record<K, V>>) => unknown
} & {
	_: (variant: T) => unknown
})

type MatchReturn<H> = {
	[K in keyof H]: H[K] extends (...args: never[]) => infer R ? R : never
}[keyof H]

/** Match on a Verdict `Result<T, E>` (`Ok` / `Err`). */
export function match<T, E, R1, R2>(
	value: Result<T, E>,
	handlers: { Ok: (v: T) => R1; Err: (e: E) => R2 },
): R1 | R2

/** Match on a union with a standard discriminant key and exhaustive handlers. */
export function match<
	T extends Record<string, unknown>,
	H extends MatchHandlers<T, DiscriminantOf<T>>,
>(value: T, handlers: H): MatchReturn<H>

/** Match exhaustively on a discriminated union (`tag`, `_tag`, `type`, `kind`, or `code`). */
export function match(value: any, handlers: any): any {
	if (value instanceof Ok || value instanceof Err) {
		return value.match(handlers)
	}

	if (typeof value !== "object" || value === null) {
		throw new Error(
			"match() requires a Result or a non-null object with a discriminant key (tag, _tag, type, kind, or code).",
		)
	}

	const key = (["tag", "_tag", "type", "kind", "code"] as const).find((k) => k in value)
	if (!key) {
		throw new Error(
			"match() requires a Result or an object with a discriminant key (tag, _tag, type, kind, or code).",
		)
	}
	return matchBy(value, key, handlers)
}

/**
 * Match a discriminated union using an explicit discriminant property.
 *
 * Provide a handler for every discriminant value, or use `_` as a fallback.
 * Throws when the selected value has no matching handler.
 */
export function matchBy<
	T extends Record<string, any>,
	K extends keyof T,
	H extends MatchHandlers<T, K>,
>(value: T, discriminant: K, handlers: H): MatchReturn<H> {
	const tag = value[discriminant] as PropertyKey
	const map = handlers as Record<PropertyKey, ((v: T) => unknown) | undefined>
	const handler =
		(Object.prototype.hasOwnProperty.call(map, tag) && map[tag]) || map._

	if (!handler) {
		throw new Error(`Non-exhaustive match: unhandled variant "${String(tag)}"`)
	}

	return handler(value) as MatchReturn<H>
}

/** Construct an object variant with a `tag` discriminant and optional payload. */
export const variant = <TTag extends string, TPayload extends Record<string, unknown> = Record<string, never>>(
	tag: TTag,
	payload?: TPayload,
): { readonly tag: TTag } & TPayload => ({
	tag,
	...(payload as TPayload),
})
