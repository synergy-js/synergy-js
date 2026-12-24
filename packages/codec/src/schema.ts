import type {
	ArrayRules,
	InferShape,
	NumberRules,
	Schema,
	SchemaNode,
	Shape,
	StringRules,
} from "./types.ts"

const make = <T, O extends boolean = false>(
	node: SchemaNode,
	optional = false as O,
): Schema<T, O> => ({
	_node: node,
	_optional: optional,
})

export const s = {
	string: (rules?: StringRules) => make<string>({ kind: "string", rules }),
	number: (rules?: NumberRules) => make<number>({ kind: "number", rules }),
	boolean: (options?: { coerce?: boolean }) =>
		make<boolean>({ kind: "boolean", coerce: options?.coerce }),
	bigint: () => make<bigint>({ kind: "bigint" }),
	date: () => make<Date>({ kind: "date" }),
	bytes: () => make<Uint8Array>({ kind: "bytes" }),
	literal: <const T extends string | number | boolean>(value: T) =>
		make<T>({ kind: "literal", value }),
	enum: <const T extends readonly [string, ...string[]]>(values: T) =>
		make<T[number]>({ kind: "enum", values }),
	array: <T>(item: Schema<T, any>, rules?: ArrayRules) =>
		make<T[]>({ kind: "array", item, rules }),
	set: <T>(item: Schema<T, any>, rules?: ArrayRules) =>
		make<Set<T>>({ kind: "set", item, rules }),
	object: <S extends Shape>(shape: S) =>
		make<InferShape<S>>({ kind: "object", shape }),

	optional: <T>(inner: Schema<T, any>): Schema<T | undefined, true> =>
		make({ ...inner._node, optional: true }, true),

	/** Mirrors Rust `#[serde(default)]` */
	default: <T>(inner: Schema<T, any>, fallback: T | (() => T)): Schema<T, true> =>
		make(
			{
				...inner._node,
				optional: true,
				default: typeof fallback === "function" ? (fallback as () => T) : () => fallback,
			},
			true,
		),

	/** Mirrors Rust `#[serde(rename = "wire_name")]` */
	rename: <T, O extends boolean>(wireName: string, inner: Schema<T, O>): Schema<T, O> =>
		make({ ...inner._node, wireName }, inner._optional),

	/** Attaches a custom predicate invariant to any schema */
	refine: <T, O extends boolean>(
		inner: Schema<T, O>,
		check: (value: T) => boolean,
		message: string,
	): Schema<T, O> =>
		make(
			{
				...inner._node,
				refinements: [...(inner._node.refinements ?? []), { check, message }],
			},
			inner._optional,
		),
}
