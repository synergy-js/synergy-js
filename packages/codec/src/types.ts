import type { AppError, Result } from "@synergy-js/verdict"

export interface StringRules {
	min?: number
	max?: number
	email?: boolean
	url?: boolean
	uuid?: boolean
	pattern?: RegExp
	trim?: boolean
	lowercase?: boolean
	uppercase?: boolean
	message?: string
}

export interface NumberRules {
	min?: number
	max?: number
	int?: boolean
	positive?: boolean
	nonnegative?: boolean
	coerce?: boolean
	message?: string
}

export interface ArrayRules {
	min?: number
	max?: number
	nonempty?: boolean
	message?: string
}

export interface Refinement<T> {
	check: (value: T) => boolean
	message: string
}

export type SchemaNode =
	| { kind: "string"; rules?: StringRules; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "number"; rules?: NumberRules; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "boolean"; coerce?: boolean; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "bigint"; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "date"; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "bytes"; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "literal"; value: string | number | boolean; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "enum"; values: readonly string[]; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "array"; item: Schema<any, any>; rules?: ArrayRules; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "set"; item: Schema<any, any>; rules?: ArrayRules; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }
	| { kind: "object"; shape: Record<string, Schema<any, any>>; refinements?: Refinement<any>[]; wireName?: string; optional?: boolean; default?: () => unknown }

export interface Schema<TRuntime, TOptional extends boolean = false> {
	readonly _node: SchemaNode
	readonly _type?: TRuntime
	readonly _optional: TOptional
}

export type Infer<S> = S extends Schema<infer T, any> ? T : never

export type Shape = Record<string, Schema<any, any>>

export type InferShape<S extends Shape> = {
	[K in keyof S as S[K]["_optional"] extends true ? never : K]: Infer<S[K]>
} & {
	[K in keyof S as S[K]["_optional"] extends true ? K : never]?: Infer<S[K]>
}

export interface StandardSchemaIssue {
	readonly message: string
	readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>
}

export type StandardSchemaResult<Output> =
	| { readonly value: Output; readonly issues?: undefined }
	| { readonly issues: ReadonlyArray<StandardSchemaIssue> }

export interface StandardSchemaProps<Input = unknown, Output = Input> {
	readonly version: 1
	readonly vendor: string
	readonly validate: (value: unknown) => StandardSchemaResult<Output>
	readonly types?: {
		readonly input: Input
		readonly output: Output
	}
}

export interface CompiledCodec<TRuntime> {
	/** Standard Schema v1 compatibility (works natively with Hono, tRPC, TanStack Form, etc.) */
	readonly "~standard": StandardSchemaProps<unknown, TRuntime>
	/** Encode rich JS value into wire-ready JSON structure */
	encode(value: TRuntime): unknown
	/** Decode & validate unknown wire data into rich JS Result */
	decode(raw: unknown): Result<TRuntime, AppError>
	/** Alias for decode() matching Zod/Valibot ergonomics */
	safeParse(raw: unknown): Result<TRuntime, AppError>
	/** Serialize directly to JSON string */
	toJSON(value: TRuntime): string
	/** Parse JSON string and hydrate rich JS Result */
	fromJSON(json: string): Result<TRuntime, AppError>
	/** Encode directly into compact binary Uint8Array */
	toBinary(value: TRuntime): Uint8Array
	/** Decode directly from compact binary Uint8Array */
	fromBinary(bytes: Uint8Array): Result<TRuntime, AppError>
}
