# Codec

`@synergy-js/codec` builds TypeScript-friendly codecs for validating and
transforming values, serializing them as JSON, or encoding them in a compact
binary format. Validation and parsing errors are returned as
`Result<T, AppError>` values from `@synergy-js/verdict`.

## Install

```sh
pnpm add @synergy-js/codec
# or: bun add @synergy-js/codec
# or: npm install @synergy-js/codec
```

## Define a schema

Use the lowercase `s` builder namespace. A schema is already an executable
codec; `compile()` is an identity helper for code that prefers to make that
step explicit.

```ts
import { s } from "@synergy-js/codec"

const User = s.object({
	id: s.bigint(),
	name: s.string({ trim: true, min: 2 }),
	email: s.string({ trim: true, lowercase: true, email: true }),
	role: s.default(s.enum(["member", "admin"] as const), "member"),
	nickname: s.optional(s.string()),
	tags: s.array(s.string(), { max: 10 }),
})

const parsed = User.decode({
	id: "9007199254740993",
	name: " Ada ",
	email: "ADA@example.test",
	tags: ["math"],
})

if (parsed.isOk()) {
	console.log(parsed.value.name) // "Ada"
	console.log(parsed.value.id) // 9007199254740993n
	console.log(parsed.value.role) // "member"
} else {
	console.error(parsed.error.message)
}
```

Object schema keys are the TypeScript/runtime property names. `s.rename(name,
codec)` changes the corresponding JSON and encoded object key without changing
that runtime property name. Unknown object keys are ignored when decoding.
`s.optional(codec)` accepts `null` or a missing value and produces `undefined`;
`s.default(codec, valueOrFactory)` uses its fallback for `null` or missing
values.

`s.refine(codec, predicate, message)` adds a validation rule, and
`s.discriminatedUnion(key, variants)` or `s.union([...])` builds union codecs.
The general union tries its variants in order.

## Builder reference

| Builder | Description |
| --- | --- |
| `s.string(rules?)` | String validation and transforms: `trim`, `lowercase`, `uppercase`, `min`, `max`, `email`, `url`, `uuid`, and `pattern`. |
| `s.number(rules?)` | Finite numbers; supports `coerce`, `int`, `positive`, `nonnegative`, `min`, and `max`. Coercion accepts non-empty strings. |
| `s.boolean({ coerce? })` | Booleans; coercion accepts `"true"`, `"false"`, `"1"`, and `"0"`. |
| `s.bigint()` | Bigints; JSON uses decimal strings and binary uses signed 64-bit values. |
| `s.date()` | Dates; JSON uses ISO strings and binary uses a float64 timestamp. |
| `s.bytes()` | `Uint8Array`; JSON uses base64 strings. |
| `s.literal(value)` | A string, number, or boolean literal. |
| `s.enum(values)` | One of a non-empty tuple of strings. |
| `s.array(item, rules?)` | An array with optional `min`, `max`, and `nonempty` constraints. |
| `s.set(item, rules?)` | A `Set` represented as a JSON/binary collection. |
| `s.object(shape)` | An object codec with inferred runtime fields. |
| `s.optional(codec)` / `s.default(codec, fallback)` | Optional input or a fallback for null/missing input. |
| `s.rename(wireName, codec)` | Use a different key in the serialized object. |
| `s.refine(codec, check, message)` | Add a predicate-based validation rule. |
| `s.union(codecs)` / `s.discriminatedUnion(key, variants)` | Ordered or tag-selected union. |

String, number, and array rules accept a `message` override. Validation errors
include a path to the failing field or array item.

## Parse and serialize

Every schema exposes these methods:

| Method | Behavior |
| --- | --- |
| `decode(raw)` | Validate/transform an unknown value to the runtime type. Returns a Verdict `Result`. |
| `safeParse(raw)` | Alias for `decode`. |
| `encode(value)` | Convert the runtime value to its JSON-compatible representation. |
| `toJSON(value)` | Serialize a runtime value to a JSON string. |
| `fromJSON(json)` | Parse JSON and validate/transform it. Returns a Verdict `Result`. |
| `toBinary(value)` | Encode a runtime value as `Uint8Array`. |
| `fromBinary(bytes)` | Decode and validate a binary value. Returns a Verdict `Result`. |

```ts
import { compile, s, type Infer } from "@synergy-js/codec"

const UserCodec = compile(s.object({
	id: s.bigint(),
	displayName: s.rename("display_name", s.string()),
	roles: s.set(s.enum(["reader", "writer"] as const)),
}))

type User = Infer<typeof UserCodec>

const user: User = {
	id: 42n,
	displayName: "Ada",
	roles: new Set(["writer"]),
}

const json = UserCodec.toJSON(user)
const fromJson = UserCodec.fromJSON(json)
const bytes = UserCodec.toBinary(user)
const fromBytes = UserCodec.fromBinary(bytes)

if (fromJson.isOk() && fromBytes.isOk()) {
	console.log(fromJson.value, fromBytes.value)
}
```

`decode`, `safeParse`, `fromJSON`, and `fromBinary` return Verdict results;
check `isOk()` / `isErr()` before using the value. `fromJSON` reports malformed
JSON as `INVALID_JSON`. Binary decoding failures use `BINARY_DECODE_ERROR`.
Encoding methods expect values that already satisfy the schema and may throw
for invalid runtime values.

## Binary format

Binary encoding is schema-directed and does not include field names or a schema
version. Objects serialize fields in schema declaration order; keep the schema
and field order consistent between producer and consumer. Strings and bytes
have 32-bit length prefixes, collection lengths are 32-bit, numbers and dates
use 64-bit floats, and bigints use signed 64-bit integers. Booleans use one
byte. Union variants use a one-byte index.

Because `bigint` uses a signed 64-bit representation, binary encoding supports
values from `-(2 ** 63)` through `2 ** 63 - 1`; larger values are still
supported by the JSON representation. The format is compact but is not
self-describing or automatically versioned.

## Environment variables

`createEnv()` validates fields lazily as they are accessed. Set `eager: true`
to validate all fields immediately; eager validation throws on invalid
configuration. Use `safeEnv()` for a non-throwing `Result`.

```ts
import { createEnv, safeEnv, s } from "@synergy-js/codec"

const Env = {
	PORT: s.number({ coerce: true, int: true, min: 1, max: 65535 }),
	HOSTS: s.array(s.string()),
	DEBUG: s.default(s.boolean({ coerce: true }), false),
}

const env = createEnv(Env, {
	source: {
		PORT: "3000",
		HOSTS: "api.example.test,admin.example.test",
	},
})

console.log(env.PORT, env.HOSTS, env.DEBUG)

const checked = safeEnv(Env, { source: process.env })
if (checked.isErr()) console.error(checked.error.note)
```

Empty environment strings are treated as unset. Array-valued fields split
comma-separated strings and trim/remove empty items. `safeEnv()` eagerly
validates and returns one error containing the invalid variable names.

## Standard Schema

Each codec implements Standard Schema v1 through its `~standard` property,
including `validate(value)`. This allows compatible validation consumers to
use Codec schemas directly.

## Exports

The package root exports `s`, `compile`, `Codec`, `Infer`, `InferShape`,
`Shape`, rule and Standard Schema types, binary reader/writer helpers, and the
`createEnv` / `safeEnv` environment helpers. `Schema` and `CompiledCodec` are
type aliases for `Codec`.
