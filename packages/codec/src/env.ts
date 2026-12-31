import { err, ok, type AppError, type Result } from "@synergy-js/verdict"
import type { Codec, InferShape, Shape } from "./types.ts"

export interface CreateEnvOptions {
	/** Validate all schema variables immediately instead of lazily on property access. */
	eager?: boolean
	/** Custom environment dictionary (defaults to `process.env`). */
	source?: Record<string, string | undefined>
}

export type InferredEnv<S extends Shape> = Readonly<InferShape<S>>

const preprocessEnvValue = (raw: string | undefined, codec: Codec<any, any>): unknown => {
	// Treat empty string in env vars as unset so `.optional()` and `.default()` trigger
	if (raw === undefined || raw === "") return undefined
	// If the codec expects an array (tagged via `_isArray`), split comma-separated env strings
	if ((codec as Codec<any, any> & { _isArray?: boolean })._isArray) {
		return raw
			.split(",")
			.map((item) => item.trim())
			.filter(Boolean)
	}
	return raw
}

/**
 * Eagerly validate an environment dictionary against a `Codec` shape,
 * returning a Verdict `Result<InferredEnv<S>, AppError>` with zero thrown exceptions.
 */
export const safeEnv = <S extends Shape>(
	shape: S,
	options?: Omit<CreateEnvOptions, "eager">,
): Result<InferredEnv<S>, AppError> => {
	const source = options?.source ?? process.env
	const out: Record<string, unknown> = {}
	const issues: Array<{ key: string; message: string }> = []

	for (const [key, codec] of Object.entries(shape)) {
		const prepared = preprocessEnvValue(source[key], codec)
		const res = codec._decodeAt(prepared, key)
		if (res.isErr()) {
			issues.push({ key, message: res.error.message })
		} else {
			out[key] = res.value
		}
	}

	if (issues.length > 0) {
		return err({
			code: "ENV_VALIDATION_ERROR",
			message: `Invalid environment configuration (${issues.length} variable(s) failed)`,
			context: { issues },
			note: issues.map((i) => `${i.key}: ${i.message}`).join("; "),
			help: "check your .env file or process environment variables",
		})
	}

	return ok(Object.freeze(out) as InferredEnv<S>)
}

/**
 * Create a lazy (or eager) validated environment Proxy backed by `@synergy-js/codec`.
 */
export const createEnv = <S extends Shape>(
	shape: S,
	options?: CreateEnvOptions,
): InferredEnv<S> => {
	const source = options?.source ?? process.env

	if (options?.eager) {
		const res = safeEnv(shape, options)
		if (res.isErr()) {
			throw new Error(res.error.note ? `${res.error.message}\n  = note: ${res.error.note}` : res.error.message)
		}
		return res.value
	}

	return new Proxy({} as InferredEnv<S>, {
		get(_, prop: string | symbol) {
			if (typeof prop !== "string" || !Object.prototype.hasOwnProperty.call(shape, prop)) {
				return undefined
			}
			const codec = shape[prop]!
			const prepared = preprocessEnvValue(source[prop], codec)
			const res = codec._decodeAt(prepared, prop)
			if (res.isErr()) {
				throw new Error(`[Env Error] ${res.error.message}`)
			}
			return res.value
		},
		ownKeys() {
			return Object.keys(shape)
		},
		getOwnPropertyDescriptor(_, prop) {
			if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(shape, prop)) {
				return { enumerable: true, configurable: true }
			}
			return undefined
		},
	})
}
