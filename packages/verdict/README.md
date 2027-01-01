<div align="center">
  <h1>Verdict</h1>
  <img src="./logo.svg" alt="Verdict" width="180" height="180" />
  <h3>Rust-inspired "Result" based error handling and "Miette" inspired error formatting</h3>
</div>

## Features
- Customizable/descriptive error messages
- Typed success and failure values
- Composable pipelines
- Sync/async operations

## Install

```sh
pnpm add @synergy-js/verdict
# or: bun add @synergy-js/verdict
# or: npm install @synergy-js/verdict
```
## Structured errors and diagnostics

`AppError` is the standard error shape used by Verdict:

```ts
interface AppError {
	code: string
	message: string
	status?: number
	context?: Record<string, unknown>
	cause?: unknown
	origin?: string
	note?: string
	help?: string
}
```

`isAppError(value)` is a type guard for the required `code` and `message`
fields. Optional properties provide HTTP status, debugging context, a wrapped
cause, source location, and diagnostic notes or help.

Use `formatError` to turn those fields into a compact, actionable diagnostic:

```ts
import { err, formatError, type AppError } from "@synergy-js/verdict"

const failure = err<AppError>({
	code: "USER_LOOKUP_FAILED",
	message: "Could not load user",
	status: 503,
	origin: "src/users.ts:18:9",
	cause: new Error("Database connection refused"),
	context: { userId: "42" },
	help: "Check that the database is reachable, then retry.",
})

console.error(formatError(failure, { color: false }))
```

Output:
```text
error[USER_LOOKUP_FAILED]: Could not load user
  --> src/users.ts:18:9
   |
   = caused by:
       0: Database connection refused
   = note: userId=42
   = help: Check that the database is reachable, then retry.
```

`formatError(error, options?)` renders an `AppError` or `Err<AppError>` as a
diagnostic string, including origin/cause/context/note/help when available.
`options.color` overrides ANSI color detection and `options.showOrigin` toggles
the origin line. `captureOrigin(skipFrames?)` captures a user call site on
runtimes with V8-compatible stack capture; otherwise it returns `undefined`.

## Results

`Result<T, E>` is either `Ok<T>` or `Err<E>`. Use the constructors or their
short aliases:

```ts
import { err, ok, type Result } from "@synergy-js/verdict"

const findUser = (id: string): Result<{ id: string }, { code: string; message: string }> =>
	id === "42"
		? ok({ id })
		: err({ code: "USER_NOT_FOUND", message: `No user with id ${id}` })

const result = findUser("42")
const label = result.match({
	Ok: (user) => `Found ${user.id}`,
	Err: (error) => `${error.code}: ${error.message}`,
})
```

`Ok` and `Err` expose the same core operations:

- `isOk()` / `isErr()` narrow the union; `match()` handles either branch.
- `map()` transforms success, while `mapErr()` transforms failure.
- `andThen()` chains a function that returns another `Result`; `orElse()` recovers from an error.
- `filter(predicate, onFalse)` converts a rejected success into an error.
- `inspect()` / `inspectErr()` run branch-specific side effects without changing the result.
- `unwrap()` returns the success value or throws. `expect(message)` throws with a custom message.
- `unwrapOr(fallback)` / `unwrapOrElse(makeFallback)` return a success or a fallback.
- `toNullable()` returns the value or `null`; `toTuple()` returns `[null, value]` or `[error, null]`.
- `Err.format()` formats an `AppError`; `Err.print()` writes it to stderr.

Prefer `match()` or the fallback helpers at application boundaries. `unwrap()`
and `expect()` are escape hatches for cases where throwing is intentional.

## Exception-safe operations

`trySync` converts a thrown value into `Err`. Existing `AppError` objects are
preserved; other failures are wrapped with a stable code and original `cause`.

```ts
import { trySync } from "@synergy-js/verdict"

const config = trySync(
	() => JSON.parse(source) as { port: number },
	"INVALID_CONFIG_JSON",
)

if (config.isErr()) {
	console.error(config.error.code, config.error.message)
} else {
	console.log(config.value.port)
}
```

`tryAsync` returns a `ResultAsync<T, AppError>`. Awaiting it gives an `Ok` or
`Err`—not the raw value—and an operation failure does not reject the returned
promise:

```ts
import { tryAsync } from "@synergy-js/verdict"

const result = await tryAsync(
	async () => {
		const response = await fetch("https://example.test/users/42")
		if (!response.ok) throw new Error(`HTTP ${response.status}`)
		return response.json() as Promise<{ id: string }>
	},
	{
		attempts: 3, // total calls, including the first
		delayMs: 100,
		backoffFactor: 2,
		withJitter: true,
		shouldRetry: (cause) => !(cause instanceof Error && cause.message.includes("404")),
	},
	"USER_FETCH_FAILED",
)

const user = result.unwrapOr({ id: "guest" })
```

Retry options are optional. `signal` prevents future attempts and interrupts
retry delays; pass it to the operation too if in-flight work supports
cancellation. `mapError` can map failures to a custom error type. Without it,
existing `AppError` values pass through and other thrown values become
`AppError`s using the supplied fallback code (default:
`UNKNOWN_ASYNC_ERROR`).

## Pipelines

Use `pipeSync` with a `Result`; use `pipeAsync` with a Result, a promise of a
Result, or a `ResultAsync`. `pipeAsync(promise, onError)` also wraps an ordinary
promise and maps its rejection:

```ts
import { pipeAsync, tryAsync } from "@synergy-js/verdict"

const message = await pipeAsync(
	tryAsync(() => loadOrder("order-7"), "ORDER_LOAD_FAILED"),
)
	.filter(
		(order) => order.items.length > 0,
		() => ({ code: "EMPTY_ORDER", message: "The order has no items" }),
	)
	.andThen((order) => tryAsync(() => charge(order), "PAYMENT_FAILED"))
	.match({
		Ok: (receipt) => `Charged ${receipt.id}`,
		Err: (error) => `Could not complete order: ${error.message}`,
	})
```

`ResultAsync` is PromiseLike, so it can be awaited directly. Its `map`,
`mapErr`, `andThen`, `orElse`, `filter`, and `inspect` methods also accept
asynchronous callbacks. `unwrap()` on `ResultAsync` resolves to the wrapped
`Result`; it does not unwrap the success value.

## Combining and converting results

`result.all()` (also exported as `all`) combines a tuple of results. It returns
the first `Err`, or an `Ok` containing the success values in tuple order:

```ts
import { all, ok } from "@synergy-js/verdict"

const combined = all([ok("admin" as const), ok(200), ok(true)] as const)
// Result<["admin", number, boolean], never>
```

`fromNullable(value, onNull)` returns `Ok(value)` for non-null values, otherwise
calls `onNull` and returns `Err`.

## Matching tagged unions

`match()` also handles ordinary discriminated unions using `tag`, `_tag`,
`type`, `kind`, or `code`. Handlers are checked against the union:

```ts
import { match, variant } from "@synergy-js/verdict"

type Job =
	| { tag: "queued"; position: number }
	| { tag: "done"; output: string }

const job: Job = variant("queued", { position: 2 })
const label = match(job, {
	queued: ({ position }) => `Queue position ${position}`,
	done: ({ output }) => `Finished: ${output}`,
})
```

For a custom discriminant property, use `matchBy(value, key, handlers)`.
Handlers may include `_` as a fallback; a missing handler without a fallback
throws at runtime. `variant(tag, payload?)` constructs a tagged object.


## Type helpers

- `InferOk<R>` and `InferErr<R>` extract the success and error types from a `Result`.
- `ResultTuple<T, E>` describes the `[error, data]` tuple returned by `toTuple()`.
- `RetryOptions<E>` and `TryAsyncOptions<E>` describe retry, cancellation, and error mapping options.

## License
MIT
