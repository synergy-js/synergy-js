<div align="center">
<h1>Verdict</h1>
  <img src="./logo.svg" alt="Verdict" width="250" height="250" />
  <p>Typed, zero-throw error handling and exhaustive pattern matching for TypeScript.</p>
</div>

JIT-compiled, Rust Serde inspired schema validator and multi-format serializer for TypeScript. 
Compiles schemas into unrolled JavaScript functions for JSON validation, compact `DataView` 
binary (`Uint8Array`) serialization, Standard Schema v1 (`~standard`), and `@synergy-js/verdict` `Result` pipelines.

## Features

- **JIT-Compiled Hot Paths (`compile`)**: Compiles schemas once into flat, unrolled JavaScript encoder/decoder functions—eliminating runtime schema tree-walking and FFI overhead.
- **Built-In Validation & Transforms**: Validate `min`, `max`, `email`, `url`, `uuid`, `pattern`, `int`, `positive`, `nonnegative`, `nonempty`, `enum`, custom `s.refine()` predicates, string normalization (`trim`, `lowercase`, `uppercase`), and form/query `coerce` rules.
- **Multi-Format Wire Drivers (JSON + Binary)**: Encode and decode the exact same schema to human-readable JSON (`toJSON` / `fromJSON`) or compact little-endian `DataView` binary (`toBinary` / `fromBinary`) with zero base64 bloat.
- **Standard Schema v1 (`~standard`)**: Compatible out of the box with Hono, tRPC, TanStack Form/Router, and any library accepting Standard Schema v1 validators.
- **Rich JavaScript Types & Serde Attributes**: Preserves `bigint`, `Date`, `Set`, and `Uint8Array` across formats, with `s.rename` (`#[serde(rename)]`), `s.default` (`#[serde(default)]`), and `s.optional`.
- **Verdict `Result` Integration**: Never throws on malformed input—returns structured `@synergy-js/verdict` `Result<T, AppError>` values with exact nested paths.

## Installation

```bash
pnpm add @synergy-js/codec
```

## Examples

### Define and compile a schema
Define your data structure using s.*, extract the TypeScript type with `Infer`, 
and compile the codec once at module startup

```ts
import { compile, s, type Infer } from "@synergy-js/codec"

const UserPacketSchema = s.object({
	id: s.bigint(),
	username: s.rename("user_name", s.string({ trim: true, min: 3, max: 20, pattern: /^[a-z0-9_]+\$/ })),
	email: s.string({ trim: true, lowercase: true, email: true }),
	role: s.default(s.enum(["user", "admin", "architect"] as const), "user"),
	score: s.number({ min: 0, max: 100 }),
	active: s.boolean(),
	createdAt: s.rename("created_at", s.date()),
	roles: s.set(s.string(), { nonempty: true }),
	tags: s.array(s.string(), { max: 5 }),
	avatar: s.bytes(),
	nickname: s.optional(s.string({ min: 2 })),
	retries: s.default(s.number({ int: true, nonnegative: true }), 3),
})

type UserPacket = Infer<typeof UserPacketSchema>

const UserPacketCodec = compile(UserPacketSchema)
```

### Validate Unknown Input, Forms & JSON
```ts
// Validate any unknown object (API body, form data, query params)
const parsed = UserPacketCodec.safeParse(rawInput)

if (parsed.isOk()) {
	console.log(parsed.value.id)        // bigint
	console.log(parsed.value.createdAt) // Date
	console.log(parsed.value.roles)     // Set<string>
} else {
	console.error(parsed.error.code, parsed.error.message)
}

// Or serialize/deserialize JSON strings directly
const json = UserPacketCodec.toJSON(sample)
const fromJson = UserPacketCodec.fromJSON(json)
```

### JSON Serialization & Deserialization
- `toJSON()` maps field names (username -> user_name) and encodes rich types 
(bigint -> decimal string, Date -> ISO-8601, Set -> array, Uint8Array -> base64). 
- `fromJSON()` validates and hydrates them back into native JS instances

```ts
const json = UserPacketCodec.toJSON({
	id: 9007199254740993n,
	username: "mpayne",
	score: 99.5,
	active: true,
	createdAt: new Date("2026-12-23T02:40:00.000Z"),
	roles: new Set(["admin", "architect"]),
	tags: ["synergy", "ts"],
	avatar: new Uint8Array([1, 2, 3, 255]),
})

const res = UserPacketCodec.fromJSON(json)

if (res.isOk()) {
	console.log(res.value.id)        // 9007199254740993n (bigint)
	console.log(res.value.createdAt) // Date instance
	console.log(res.value.roles)     // Set { 'admin', 'architect' }
} else {
	console.error(res.error.code, res.error.message)
}
```

### Coercion & Custom s.refine() Invariants
```ts
import { compile, s } from "@synergy-js/codec"

const SignupCodec = compile(
	s.refine(
		s.object({
			password: s.string({ min: 8 }),
			confirm: s.string({ min: 8 }),
			age: s.number({ coerce: true, int: true, min: 18 }),
			acceptTerms: s.boolean({ coerce: true }),
		}),
		(data) => data.password === data.confirm,
		"Passwords do not match",
	),
)
```

### Compact Binary Serialization (Uint8Array)
Use `toBinary()` and `fromBinary()` for WebSockets,` @synergy-js/relay` payloads, 
or binary storage—encoding bigint as 8-byte BigInt64, number / Date as 8-byte Float64,
and Uint8Array as raw length-prefixed bytes without base64 overhead
```ts
const bytes: Uint8Array = UserPacketCodec.toBinary(packet)
const decoded = UserPacketCodec.fromBinary(bytes)
```

### Standard Schema v1 (~standard)
Every compiled codec exposes ["~standard"] (version: 1) so you can pass it directly to Standard Schema-compatible 
routers and form libraries without adapter wrappers
```ts
const result = UserPacketCodec["~standard"].validate(unknownInput)
```

## Schema Reference
| Builder | Options / Rules| Runtime Type| 
| ---     | ---          | ---             |
| s.string(rules?) | min, max, email, url, uuid, pattern, trim, lowercase, uppercase, message | string|
| s.number(rules?) | min, max, int, positive, nonnegative, coerce, message| number|
| s.boolean(opts?)| coerce ("true" / "false" / "1" / "0")| boolean |
| s.enum(values)| Readonly tuple of allowed string literals| T[number]|
| s.literal()| Exact string, number, or boolean literal | typeof val |
| s.bigint()| Decimal string/number/bigint -> bigint (i64 in binary) | bigint |
| s.literal(val)| typeof val	| Exact literal	  |
| s.date() | ISO string/epoch ms/Date -> Date (f64 in binary)| Date|
| s.bytes()| Base64 string/Uint8Array -> Uint8Array (raw bytes in binary)| Uint8Array|
| s.array(item, rules?)| min, max, nonempty, message| T[]|
| s.set(item, rules?)| min, max, nonempty, message| Set<T>|
| s.object(shape)| Object schema with field-level rename, optional, and default| InferShape<S>|
| s.optional(inner)| Allows undefined or null| T or Undefined|
| s.default(inner, val)| Hydrates val or val() when missing (#[serde(default)])| T |
| s.rename(key, inner)| Maps wire key key to TS property (#[serde(rename)])| T|
| s.refine(inner, fn, msg)| Attaches custom predicate validation to any schema| T|


## API Reference
| Export| Description  |
| ---     | ---         |
| S | Schema builder namespace (`string`, `number`, `boolean`, `bigint`, `date`, `bytes`, `literal`, `array`, `set`, `object`, `optional`, `default`, `rename`) |
| compile(schema) | Compiles a schema into a CompiledCodec<T> (`encode`, `decode`,`toJSON`, `fromJSON`, `toBinary`, `fromBinary`).|
| compileBinary(schema) | Compiles only the binary `toBinary` / `fromBinary` functions for a schema.|
| Infer<TSchema> | Extracts the hydrated runtime TypeScript type from a schema definition.|