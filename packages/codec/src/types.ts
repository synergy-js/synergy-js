import type { AppError, Result } from "@synergy-js/verdict"
import type { ByteReader, ByteWriter } from "./binary.ts"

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

export interface Codec<TRuntime, TOptional extends boolean = false> {
	readonly _optional: TOptional
	readonly _isArray?: boolean
	readonly _wireName?: string
	readonly "~standard": StandardSchemaProps<unknown, TRuntime>
	_writeBin(w: ByteWriter, val: TRuntime): void
	_readBin(r: ByteReader): TRuntime
	_decodeAt(raw: unknown, path: string): Result<TRuntime, AppError>

	encode(value: TRuntime): unknown
	decode(raw: unknown): Result<TRuntime, AppError>
	safeParse(raw: unknown): Result<TRuntime, AppError>
	toJSON(value: TRuntime): string
	fromJSON(json: string): Result<TRuntime, AppError>
	toBinary(value: TRuntime): Uint8Array
	fromBinary(bytes: Uint8Array): Result<TRuntime, AppError>
}

export type Infer<C> = C extends Codec<infer T, any> ? T : never
export type Shape = Record<string, Codec<any, any>>

export type InferShape<S extends Shape> = {
	[K in keyof S as S[K]["_optional"] extends true ? never : K]: Infer<S[K]>
} & {
	[K in keyof S as S[K]["_optional"] extends true ? K : never]?: Infer<S[K]>
}
