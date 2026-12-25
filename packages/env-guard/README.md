# @synergy-js/env-guard

Lightweight, Zod-free environment variable schema builder, coercer, and Proxy gateway for Node, Bun, 
and browsers—supporting lazy or eager validation, custom `.refine()` invariants, isolated `source` dictionaries, 
and `@synergy-js/verdict` `Result` returns.

## Features

- **String-to-Type Coercion (`e.*`)**: Automatically parses raw environment strings into typed `string`, `number`, `boolean` (`"true"` / `"1"`), union `enum`, and comma-separated `array` values.
- **Lazy Proxy Gateway + Test Isolation**: Reads from `process.env` (or a custom `source` map) dynamically on property access so tests can mutate env vars without reloading modules.
- **Fail-Fast Aggregated Startup Validation (`eager: true` / `validateAll`)**: Validates every key at startup and throws a single `EnvValidationError` listing all missing or invalid variables at once.
- **Verdict `Result` Integration (`safeEnv`)**: Returns `Result<InferredEnv<S>, AppError>` with structured `context.issues` for zero-exception startup checks.
- **Fluent Invariants**: Chain `.default()`, `.optional()`, `.refine()`, and `.error()` without heavy schema library overhead.

## Installation

```bash
pnpm add @synergy-js/env-guard @synergy-js/verdict
```

## Usage
### Define & Validate Environment Variables
```ts
import { createEnv, e } from "@synergy-js/env-guard"

export const env = createEnv(
	{
		PORT: e
			.number()
			.default(3000)
			.refine((port) => port > 0 && port < 65536, "Port must be between 1 and 65535"),
		NODE_ENV: e.enum(["development", "production", "test"] as const).default("development"),
		DEBUG: e.boolean().default(false),
		CORS_ORIGINS: e.array(e.string()).default(["http://localhost:3000"]),
		API_KEY: e.string().error("API_KEY is required to start the server"),
		OPTIONAL_SENTRY_DSN: e.string().optional(),
	},
	{ eager: true },
)

console.log(env.PORT)         // number (e.g. 3000)
console.log(env.CORS_ORIGINS) // string[]
```

### Custom source Map (Browsers & Isolated Tests)
Pass source to read from import.meta.env in Rsbuild/Vite apps or a plain object in bun test without touching process.env

```ts
import { createEnv, e } from "@synergy-js/env-guard"

const testEnv = createEnv(
	{
		PORT: e.number().default(8080),
		FEATURE_FLAGS: e.array(e.string()),
	},
	{
		source: {
			PORT: "9000",
			FEATURE_FLAGS: "relay, devtools, codec",
		},
	},
)

console.log(testEnv.PORT)          // 9000
console.log(testEnv.FEATURE_FLAGS) // ["relay", "devtools", "codec"]
```


## Non-Throwing Validation with safeEnv (@synergy-js/verdict)
Use safeEnv() to receive a `@synergy-js/verdict` Result instead of throwing EnvValidationError
```ts
import { e, safeEnv } from "@synergy-js/env-guard"

const res = safeEnv({
	DATABASE_URL: e.string(),
	PORT: e.number().default(3000),
})

if (res.isErr()) {
	console.error(res.error.code)           // "ENV_VALIDATION_ERROR"
	console.error(res.error.context?.issues) // [{ key: "DATABASE_URL", message: "..." }]
} else {
	console.log("Listening on", res.value.PORT)
```


## API

| Export | Description|
| --- | --- |
| `e.string()` | Validates a non-empty string value.|
| `e.number()` | Coerces numeric strings ("3000") or numbers into finite number values.|
| `e.boolean()` | Coerces booleans or "true" / "1" strings into boolean|
| `e.enum(values)` | Restricts values to a readonly tuple of allowed string literals|
| `e.array(itemBuilder)` | Parses arrays or trims comma-separated strings ("a, b, c") through itemBuilder |
| `.default(value)` | Supplies a fallback when the variable is undefined or ""|
| `.optional()` | Adds a custom predicate invariant on the parsed value.|
| `.refine(fn, message)` | Touch every key and throw one aggregated `EnvValidationError` |
| .error(message) | Overrides the error message when missing or invalid. |
| createEnv(schema, options?) | Returns a typed Proxy over options.source ?? process.env (eager: true validates immediately)|
| validateAll(env)| Eagerly validates all schema keys and throws an aggregated EnvValidationError|
| safeEnv(schema, options?)| Eagerly validates all schema keys and returns Result<InferredEnv<S>, AppError>|
| EnvValidationError| Aggregated error class exposing issues: ReadonlyArray<{ key, message }>|


## License
MIT
