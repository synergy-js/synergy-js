import { Err } from "./err.ts"
import { Ok } from "./ok.ts"
import type { Result } from "./types.ts"

type DefaultDiscriminant = "tag" | "_tag" | "type" | "kind" | "code"

type DiscriminantOf<T> = Extract<keyof T, DefaultDiscriminant>

type MatchHandlers<T, K extends keyof T, R> =
	| ({
	[V in T[K] & PropertyKey]: (variant: Extract<T, Record<K, V>>) => R
} & Record<string, ((variant: any) => R) | undefined>)
	| ({
	[V in T[K] & PropertyKey]?: (variant: Extract<T, Record<K, V>>) => R
} & {
	_: (variant: T) => R
} & Record<string, ((variant: any) => R) | undefined>)
/** Match on a Verdict `Result<T, E>` (`Ok` / `Err`). */
export function match<T, E, R>(
	value: Result<T, E>,
	handlers: { Ok: (v: T) => R; Err: (e: E) => R },
): R

/** Match exhaustively on a discriminated union (`tag`, `_tag`, `type`, `kind`, or `code`). */
export function match<
	T extends Record<string, any>,
	R,
	K extends DiscriminantOf<T> = DiscriminantOf<T>,
>(value: T, handlers: MatchHandlers<T, K, R>): R

export function match(value: any, handlers: any): any {
	if (value instanceof Ok || value instanceof Err) {
		return value.match(handlers)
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
 * Exhaustive `match` expression using an explicit discriminant property name.
 */
export function matchBy<T extends Record<string, any>, K extends keyof T, R>(
	value: T,
	discriminant: K,
	handlers: MatchHandlers<T, K, R>,
): R {
	const tag = value[discriminant] as PropertyKey
	const map = handlers as Record<PropertyKey, ((v: T) => R) | undefined>
	const handler = Object.prototype.hasOwnProperty.call(map, tag) ? map[tag] : map._

	if (!handler) {
		throw new Error(`Non-exhaustive match: unhandled variant "${String(tag)}"`)
	}

	return handler(value)
}

/**
 * Helper for constructing Rust-style tagged enum variants.
 */
export const variant = <TTag extends string, TPayload extends Record<string, unknown> = {}>(
	tag: TTag,
	payload?: TPayload,
): { readonly tag: TTag } & TPayload => ({
	tag,
	...(payload as TPayload),
})
