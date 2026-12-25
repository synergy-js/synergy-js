import type { Builder } from "./builder.ts"

export type ValidatorFn<T> = (v: unknown) => T

export type EnvSchema = Record<string, Builder<any>>

export type InferredEnv<S extends EnvSchema> = {
	readonly [K in keyof S]: S[K] extends Builder<infer T> ? T : never
}

export interface CreateEnvOptions {
	/** Validate all schema variables immediately on creation instead of lazily on property access. */
	eager?: boolean
	/** Custom environment dictionary (defaults to `process.env`; pass `import.meta.env` in browsers or a plain object in tests). */
	source?: Record<string, string | undefined>
}

export interface BuilderOptions<T> {
	hasDefault?: boolean
	defaultValue?: T
	isOptional?: boolean
}

export interface EnvIssue {
	key: string
	message: string
}
