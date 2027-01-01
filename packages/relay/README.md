<div align="center">
<h1>Relay</h1>
  <img src="./logo.svg" alt="relay" width="250" height="250" />
  <h3>RxJS meets Kafka</h3>
</div>

Zero-dependency async event bus, stream engine, and plugin hook runner with Kafka-style consumer offsets, NATS request/reply RPC, dead-letter queues, and built-in DevTools.

## Install

```sh
pnpm add @synergy-js/relay
# or: bun add @synergy-js/relay
# or: npm install @synergy-js/relay
```

## Create an event engine

Pass an event map to `EventEngine` to type event names and payloads. Events
whose type includes `undefined` may be emitted without a payload.

```ts
import { EventEngine } from "@synergy-js/relay"

type AppEvents = {
	"user:created": { id: string; email: string }
	"order:paid": { orderId: string; total: number }
	"cache:clear": undefined
}

const bus = new EventEngine<AppEvents>({
	historySize: 500,
	deadLetterSize: 100,
	requestTimeoutMs: 5_000,
})

const unsubscribe = bus.on("user:created", (user, meta) => {
	console.log(`#${meta.id} created ${user.email}`)
})

const stored = await bus.emit("user:created", {
	id: "u_42",
	email: "ada@example.test",
}, {
	correlationId: "request-17",
	headers: { source: "signup" },
})

console.log(stored.meta.timestamp)
unsubscribe()
```

`events` is a shared default `EventEngine`; instantiate `EventEngine` when you
want an isolated bus. `emit()` stores the event in the bounded history and
awaits matching handlers in descending priority order. Handler failures are
captured rather than thrown from `emit()`.

`EngineOptions` supports `historySize` (default `500`), `deadLetterSize`
(default `100`), `requestTimeoutMs` (default `5000`), `onUnhandledError`, and a
custom `offsetStore` implementing `OffsetStore`. The default offset store is
in-memory; implement `get`, `set`, and `delete` to persist consumer offsets
elsewhere.

## Subscriptions and patterns

`on(pattern, handler, options?)` subscribes until its returned unsubscribe
function is called. `once()` removes itself after the first successful
matching dispatch. Patterns support:

- Exact names, such as `"user:created"`.
- `*` for one colon-delimited segment, such as `"order:*"`.
- `**` for any sequence of segments, such as `"order:**"`.
- `"*"` or `"**"` to match any non-empty event name.

```ts
const off = bus.on("order:*", async (order, meta) => {
	console.log(meta.event, order.orderId)
}, {
	priority: 10,
	group: "billing",
	fromBeginning: true,
})

const offMany = bus.onMany(
	{
		"user:created": (user) => sendWelcomeEmail(user.email),
		"cache:clear": () => clearCache(),
	},
	{ priority: 1 },
)

// Or apply one handler to several patterns:
const offPatterns = bus.onMany(["order:paid", "order:refunded"], handleOrder)

off()
offMany()
offPatterns()
```

`priority` controls handler order for a given event. A `group` tracks a shared
committed event ID in the configured offset store. Successful handling advances
that offset; failed handling does not. A late subscription with a group starts
from its stored offset, while `fromBeginning: true` requests replay from the
oldest retained event. Replay is bounded by the engine's history size; it is
not durable message-broker storage.

`emitSerial([{ topic, payload, options? }, ...])` emits a list of events one at
a time. `emit(event, payload?, options?)` accepts `EmitOptions` for
`correlationId`, `causationId`, `replyTo`, and `headers`; a correlation ID
string is also accepted as a shorthand.

## History and handler failures

The engine retains a bounded in-memory history and bounded dead-letter buffer.
It does not publish a special `"$dead-letter"` event.

```ts
const failed = bus.on("order:paid", async () => {
	throw new Error("temporary downstream failure")
})

await bus.emit("order:paid", { orderId: "o_1", total: 25 })

const entries = bus.getDeadLetters()
console.error(entries[0]?.error)
await bus.retryDeadLetters() // re-emits buffered failures; failures may recur
bus.clearDeadLetters()
failed()
```

Supply `onUnhandledError(entry)` in `EngineOptions` to observe each handler
failure as it is recorded. Use `inspect()` or `getHistory()` to read retained
events, `replay({ event?, sinceId?, limit? })` to query matching history, and
`clearHistory()` to empty it. `stats()` reports sequence, active patterns,
responders, offsets, and buffer counts.

## Async streams

`stream(pattern, options?)` returns an `EventStream<StoredEvent<T>>`. Breaking
out of `for await...of` unsubscribes its source; `signal` can stop it externally.
`replay: true` asks the stream subscription to replay retained history.

```ts
const controller = new AbortController()

for await (const event of bus.stream<AppEvents["order:paid"]>("order:*", {
	replay: true,
	signal: controller.signal,
	maxQueueSize: 100,
	overflowStrategy: "drop-oldest",
})) {
	console.log(event.meta.event, event.payload.orderId)
	if (event.payload.total === 0) break
}
```

Overflow strategies are `"drop-oldest"` (default), `"drop-newest"`, and
`"error"`. `EventStream` also provides lazy `map`, `filter`, `tap`, `take`,
`takeUntil`, `debounceTime`, `bufferTime`, `subscribe`, and static `merge`.

## Request/reply

`respond()` registers one handler for a topic and returns an unsubscribe
function. `request()` resolves to a Verdict `Result<TResponse, AppError>`; it
does not throw for a missing responder, handler failure, or timeout.

```ts
import { EventEngine } from "@synergy-js/relay"

const bus = new EventEngine()
const stop = bus.respond<{ id: string }, { id: string; role: string }>(
	"user:lookup",
	(request) => ({ id: request.id, role: "admin" }),
)

const result = await bus.request<{ id: string }, { id: string; role: string }>(
	"user:lookup",
	{ id: "u_42" },
	{ timeoutMs: 2_000, correlationId: "req-1" },
)

if (result.isOk()) console.log(result.value.role)
else console.error(result.error.code, result.error.message)

stop()
```

The default timeout is `requestTimeoutMs` from `EngineOptions`, or 5000 ms.

## Stage 3 decorators

Decorators use standard Stage 3 method decorators; do not enable legacy
`experimentalDecorators`. `@On` and `@Once` register the bound method when an
instance is created. They use the shared `events` engine by default; pass an
engine or `{ engine, group, fromBeginning, priority }` to customize.

```ts
import { EventEngine, On, Once, Retry } from "@synergy-js/relay"

const bus = new EventEngine()

class Workers {
	@On<{ id: string }>("job:run", { engine: bus, group: "workers" })
	@Retry({
		attempts: 3, // retries after the initial call
		delayMs: 100,
		backoff: 2,
		onRetry: (error, attempt, nextDelayMs) => {
			console.warn("retry", attempt, nextDelayMs, error)
		},
	})
	async run(job: { id: string }) {
		console.log("Running", job.id)
	}

	@Once("app:ready", bus)
	ready() {
		console.log("Ready once")
	}
}

new Workers()
```

`@Respond(topic, engine?)` registers a method as an RPC responder.
`@Debounce(waitMs?)` delays a `void`/`Promise<void>` method until calls stop
arriving; `@Throttle(waitMs?)` runs at most once per interval. Both default to
100 ms. `@Retry(options?)` defaults to three retries after the initial call,
with a 100 ms initial delay and a backoff factor of two. It rethrows the final
failure.

## Browser DevTools

The optional DevTools entry point is `@synergy-js/relay/devtools`. Attach it to
a bus in a browser to inspect history, offsets, subscriptions, responders, and
dead letters:

```ts
import { events } from "@synergy-js/relay"
import { attachDevtools } from "@synergy-js/relay/devtools"

const detach = attachDevtools(events, {
	defaultOpen: false,
	exposeGlobal: true,
})

// Later, remove the panel and its subscription:
detach()
```

It is a no-op when `document` is unavailable. Set `exposeGlobal: false` to
disable `window.__RELAY__`.

## Main exports

The package root exports `EventEngine`, the shared `events` instance,
`EventStream`, `RingBuffer`, the Stage 3 decorators, and public event/engine/
stream/RPC types. DevTools are exported separately from
`@synergy-js/relay/devtools`.
