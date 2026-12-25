import { Builder } from "./builder.ts"

export const e = {
	string: (): Builder<string> =>
		new Builder((v: unknown): string => {
			if (typeof v !== "string") {
				throw new Error("must be a string")
			}
			return v
		}),

	number: (): Builder<number> =>
		new Builder((v: unknown): number => {
			if (typeof v === "number") {
				if (isNaN(v)) throw new Error("must be a valid number")
				return v
			}
			if (typeof v === "string") {
				const num = Number(v)
				if (isNaN(num) || v.trim() === "") {
					throw new Error("must be a valid number")
				}
				return num
			}
			throw new Error("must be a valid number")
		}),

	boolean: (): Builder<boolean> =>
		new Builder((v: unknown): boolean => {
			if (typeof v === "boolean") {
				return v
			}
			if (typeof v === "string") {
				return v === "true" || v === "1"
			}
			throw new Error("must be a boolean conversion target")
		}),

	enum: <T extends string>(values: readonly T[]): Builder<T> =>
		new Builder((v: unknown): T => {
			if (typeof v !== "string" || !values.includes(v as T)) {
				throw new Error(`must be one of: ${values.join(", ")}`)
			}
			return v as T
		}),

	array: <T>(itemBuilder: Builder<T>): Builder<T[]> =>
		new Builder((v: unknown): T[] => {
			let rawItems: unknown[] = []
			if (Array.isArray(v)) {
				rawItems = v
			} else if (typeof v === "string") {
				rawItems = v
					.split(",")
					.map((item: string): string => item.trim())
					.filter(Boolean)
			} else {
				throw new Error("must be an array or a comma-separated string")
			}
			return rawItems.map((item: unknown, index: number): T => {
				try {
					return itemBuilder.parse(item)
				} catch (err: any) {
					throw new Error(`item at index [${index}] is invalid: ${err.message}`)
				}
			})
		}),
}
