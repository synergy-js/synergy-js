/**
 * 1. Immutable Chains: Building types via e.number().refine(...) nests structural invariants.
 *
 * 2. Strict Proxied Entry: If any required environment criteria are breached or missing, the process aborts instantly and displays a custom error.
 *
 * 3. State Isolation: Because `env-guard` acts as a pure, zero-side-effect gateway, every single test block is instantly isolated by default.
 *
 * @module Env-Guard
 */


import { trySync, type AppError, type Result } from "@synergy-js/verdict"

import type { CreateEnvOptions, EnvIssue, EnvSchema, InferredEnv } from "./types.ts"

export * from "./types.ts"
export * from "./builder.ts"
export * from "./schema.ts"

export class EnvValidationError extends Error {
	public readonly issues: ReadonlyArray<EnvIssue>

	constructor(issues: ReadonlyArray<EnvIssue>) {
		const summary = issues.map((i) => `  - ${i.key}: ${i.message}`).join("\n")
		super(`[Env Error]: Invalid environment configuration:\n${summary}`)
		this.name = "EnvValidationError"
		this.issues = issues
	}
}

export const createEnv = <S extends EnvSchema>(
	schema: S,
	options?: CreateEnvOptions,
): InferredEnv<S> => {
	const envSource = options?.source ?? process.env

	const proxy = new Proxy(
		{},
		{
			get(_, prop: string | symbol) {
				if (typeof prop !== "string") {
					return undefined
				}
				if (!Object.prototype.hasOwnProperty.call(schema, prop)) {
					return undefined
				}

				const builder = schema[prop]!
				const value = envSource[prop]

				try {
					return builder.parse(value, prop)
				} catch (err: unknown) {
					if (err instanceof ReferenceError) {
						throw err
					}
					throw new TypeError(
						builder.customErrorMessage ||
						`[Env Error]: Variable "${prop}" is invalid: ${err instanceof Error ? err.message : err}.`,
					)
				}
			},
			ownKeys() {
				return Object.keys(schema)
			},
			getOwnPropertyDescriptor(_, prop) {
				if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(schema, prop)) {
					return { enumerable: true, configurable: true }
				}
				return undefined
			},
		},
	) as InferredEnv<S>

	if (options?.eager) {
		validateAll(proxy)
	}

	return proxy
}

/**
 * Eagerly validates every key on an env proxy at once and throws a single
 * aggregated `EnvValidationError` listing all missing or invalid variables.
 */
export const validateAll = <S extends EnvSchema>(env: InferredEnv<S>): InferredEnv<S> => {
	const issues: EnvIssue[] = []

	for (const key of Object.keys(env)) {
		try {
			void (env as Record<string, unknown>)[key]
		} catch (err: unknown) {
			issues.push({
				key,
				message: err instanceof Error ? err.message : String(err),
			})
		}
	}

	if (issues.length > 0) {
		throw new EnvValidationError(issues)
	}

	return env
}

/**
 * Eagerly validates every key on an env schema and returns a Verdict `Result`
 * instead of throwing `EnvValidationError`.
 */
export const safeEnv = <S extends EnvSchema>(
	schema: S,
	options?: Omit<CreateEnvOptions, "eager">,
): Result<InferredEnv<S>, AppError> =>
	trySync(() => createEnv(schema, { ...options, eager: true }), "ENV_VALIDATION_ERROR").mapErr(
		(err) => {
			const cause = err.cause
			if (cause instanceof EnvValidationError) {
				return {
					code: "ENV_VALIDATION_ERROR",
					message: cause.message,
					context: { issues: cause.issues },
					cause,
				}
			}
			return err
		},
	)