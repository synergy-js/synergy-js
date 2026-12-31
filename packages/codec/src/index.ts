import { collections } from "./collections.ts"
import { modifiers } from "./modifiers.ts"
import { primitives } from "./primitives.ts"

export * from "./types.ts"
export * from "./binary.ts"
export * from "./env.ts"
export type { Codec as CompiledCodec, Codec as Schema } from "./types.ts"

export const s = {
	...primitives,
	...collections,
	...modifiers,
}

/** Identity helper so both `s.object(...)` and `compile(s.object(...))` work seamlessly. */
export const compile = <T>(codec: T): T => codec