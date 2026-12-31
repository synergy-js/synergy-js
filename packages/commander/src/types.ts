export interface OptionConfig {
	readonly type: "string" | "boolean"
	readonly short?: string
	readonly multiple?: boolean
	readonly default?: string | boolean | string[] | boolean[]
	readonly description?: string
}

export type OptionsSchema = Record<string, OptionConfig>

export type InferOptionValue<T extends OptionConfig> = T["multiple"] extends true
	? T["type"] extends "boolean"
		? boolean[]
		: string[]
	: T["type"] extends "boolean"
		? boolean
		: T["default"] extends string
			? string
			: string | undefined

export type InferOptions<TSchema extends OptionsSchema> = {
	[K in keyof TSchema]: InferOptionValue<TSchema[K]>
}

export interface CommandDefinition<TOpts extends OptionsSchema = OptionsSchema, TGlobal extends OptionsSchema = OptionsSchema,> {
	readonly name: string
	readonly description: string
	readonly usage?: string
	readonly options: TOpts
	readonly action: (
		ctx: {
			readonly args: readonly string[]
			readonly options: InferOptions<TOpts>
		},
	) => Promise<void> | void
}
