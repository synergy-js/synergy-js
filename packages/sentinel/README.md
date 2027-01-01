<div align="center">
<h1>Sentinel</h1>
  <img src="./logo.svg" alt="sentinel" width="250" height="250" />
  <h3>Deterministic RAII resource guards and Go/Rust-style `defer`</h3>
</div>

Reverse-order (LIFO) cleanup without nested `try / finally` pyramids, 
backed by `@synergy-js/verdict` and TC39 Explicit Resource Management (`Symbol.asyncDispose`).

## Features

- **Go/Rust-Style `defer` Scopes (`scope`)**: Register cleanup callbacks right next to resource acquisition; guaranteed to run in strict reverse (LIFO) order whether the block succeeds or throws.
- **RAII Resource Guards (`guard`)**: Wrap any object and cleanup handler into an idempotent `ManagedResource<T>` supporting both `.use(fn)` and native `await using` (`Symbol.asyncDispose`).
- **Composable `Scope` Container**: Track multiple `Disposable` / `AsyncDisposable` objects or deferred callbacks across a request or service lifecycle and tear them down in one call.
- **Verdict `Result` Integration**: Never loses primary errors during cleanup—returns structured `@synergy-js/verdict` `Result<T, AppError>` values (`SCOPE_EXECUTION_ERROR` or `SCOPE_CLEANUP_ERROR`).

## Installation

```bash
pnpm add @synergy-js/sentinel @synergy-js/verdict
```

## Examples

### Scoped defer blocks (scope)
Eliminate nested try / finally blocks by deferring cleanups inline as each resource is acquired

```ts
import { scope } from "@synergy-js/sentinel"

const result = await scope(async (defer) => {
	const lock = await acquireLock("deploy")
	defer(() => lock.release(), "release-lock")

	const tx = await db.beginTransaction()
	defer(() => tx.rollback(), "rollback-tx")

	await tx.execute("UPDATE deployments SET active = true")
	await tx.commit()

	return { ok: true }
}, { name: "deploy-scope" })

if (result.isErr()) {
	console.error(result.error.code, result.error.message)
}

```

### Rust-Style RAII Guards (guard)
Wrap any resource (even third-party clients that do not implement Symbol.asyncDispose) 
with guaranteed single-execution cleanup

```ts
import { guard } from "@synergy-js/sentinel"

const tempDir = guard(await createTempDir(), (dir) => dir.remove())

// Option A: Scoped `.use()` returning a Verdict Result
const res = await tempDir.use(async (dir) => {
	await dir.write("bundle.js", code)
	return dir.path
})

// Option B: Native TC39 `await using` syntax
{
	await using dir = guard(await createTempDir(), (d) => d.remove())
	await dir.value.write("index.html", html)
} // Automatically cleaned up at block exit
```

### Lifecycle Scope Instances (new Scope())
Attach cleanups and native Disposable / AsyncDisposable instances to a class or request context:
```ts
import { Scope } from "@synergy-js/sentinel"

const requestScope = new Scope({ name: "http-request" })
requestScope.defer(() => metrics.flush(), "flush-metrics")

await requestScope.dispose()
```

## API Reference
| Export | Description |
| --- | --- |
| scope(fn, options?) | Runs an async callback with a defer stack, guarantees LIFO cleanup, and returns Promise<Result<T, AppError>> |
| guard(value, cleanup) | Wraps a resource and cleanup function into an idempotent ManagedResource<T> with .use(), .release(), and [Symbol.asyncDispose] |
| new Scope(options?) | Creates a standalone LIFO cleanup stack with .defer(fn, label?), .track(disposable), .dispose(), and [Symbol.asyncDispose] ||