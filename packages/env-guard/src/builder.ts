import type { BuilderOptions, ValidatorFn } from "./types.ts"

export class Builder<T> {
	private readonly _parse: ValidatorFn<T>
	public readonly customErrorMessage?: string
	private readonly refinements: Array<(val: T) => boolean>
	private readonly _hasDefault: boolean
	private readonly _defaultValue: T
	private readonly _isOptional: boolean

	constructor(
		parse: ValidatorFn<T>,
		customErrorMessage?: string,
		refinements: Array<(val: T) => boolean> = [],
		options?: BuilderOptions<T>,
	) {
		this._parse = parse
		this.customErrorMessage = customErrorMessage
		this.refinements = refinements
		this._hasDefault = options?.hasDefault ?? false
		this._defaultValue = options?.defaultValue as T
		this._isOptional = options?.isOptional ?? false
	}

	public parse = (v: unknown, propName = "value"): T => {
		if (v === undefined || v === "") {
			if (this._hasDefault) {
				return this._defaultValue
			}
			if (this._isOptional) {
				return undefined as T
			}
			throw new ReferenceError(
				this.customErrorMessage ||
				`[Env Error]: Environment variable "${propName}" is missing.`,
			)
		}

		const parsed = this._parse(v)
		for (const refineCheck of this.refinements) {
			if (!refineCheck(parsed)) {
				throw new TypeError(
					this.customErrorMessage || "Refinement validation failed.",
				)
			}
		}
		return parsed
	}

	public default(value: T): Builder<T> {
		return new Builder(this._parse, this.customErrorMessage, this.refinements, {
			hasDefault: true,
			defaultValue: value,
			isOptional: this._isOptional,
		})
	}

	public optional(): Builder<T | undefined> {
		return new Builder<T | undefined>(
			this._parse,
			this.customErrorMessage,
			this.refinements as Array<(val: T | undefined) => boolean>,
			{
				hasDefault: this._hasDefault,
				defaultValue: this._defaultValue,
				isOptional: true,
			},
		)
	}

	public refine(assertion: (val: T) => boolean, message: string): Builder<T> {
		const newRefinements = [
			...this.refinements,
			(val: T): boolean => {
				if (!assertion(val)) {
					throw new Error(message)
				}
				return true
			},
		]
		return new Builder(this._parse, this.customErrorMessage, newRefinements, {
			hasDefault: this._hasDefault,
			defaultValue: this._defaultValue,
			isOptional: this._isOptional,
		})
	}

	public error(message: string): Builder<T> {
		return new Builder(this._parse, message, this.refinements, {
			hasDefault: this._hasDefault,
			defaultValue: this._defaultValue,
			isOptional: this._isOptional,
		})
	}
}
