# @synergy-js/chrono-bus

Zero-dependency async event bus, stream engine, and plugin hook runner—combining Kafka-style replayable sequence offsets, NATS-style request/reply RPC, native `for await...of` async streams, and TC39 Stage 3 decorators in ~250 lines of TypeScript.

## Features

- **Wildcard Pub/Sub & Plugin Hooks**: Subscribe to exact events (`"order:created"`), wildcard namespaces (`"order:*"`, `"*"`), or batch-register plugin lifecycles with `onMany()`.
- **Parallel & Sequential Execution**: Dispatch handlers concurrently with `emit()` or strictly in registration order with `emitSerial()` for middleware and compiler passes.
- **Kafka-Style Consumer Groups & Replay**: Bounded `RingBuffer` history with automatic consumer offset tracking (`{ group, fromBeginning }`) so late or restarted workers catch up without duplicate processing.
- **Native `for await...of` Async Streams**: Consume live and replayed events with natural `if`, `try/catch`, and `break` control flow—replacing RxJS operator chains.
- **NATS-Style Request / Reply RPC**: Send typed requests over the bus with `request()` and handle them via `respond()` or `@Respond()` with built-in timeouts.
- **Dead-Letter Queue (`$dead-letter`)**: Handler failures never crash emitters; errors are isolated, emitted on `"$dead-letter"`, and stored for inspection or re-driving via `retryDeadLetters()`.
- **Stage 3 Method Decorators**: Declarative `@On`, `@Respond`, `@Retry`, and `@Debounce` class method decorators out of the box.

## Installation

```bash
pnpm add @synergy-js/chrono-bus
```

## Pub/Sub, Wildcards & Plugin Lifecycle Hooks
```ts
import { events, EventEngine } from "@synergy-js/chrono-bus"

// Subscribe to a wildcard namespace
const off = events.on("order:*", async (payload, meta) => {
	console.log(`[#${meta.id}] ${meta.event}:`, payload)
})

// Batch-register plugin hooks and get a single teardown handle
const unloadPlugin = events.onMany({
	"build:start": async () => console.log("Starting build..."),
	"build:transform": [
		async (code) => console.log("Pass 1:", code),
		async (code) => console.log("Pass 2:", code),
	],
})

// Concurrent dispatch (Promise.all)
await events.emit("order:created", { id: 101 })

// Ordered sequential dispatch (for middleware / compiler pipelines)
await events.emitSerial("build:transform", "const x = 1")

off()
unloadPlugin()
```

## Kafka-Style Consumer Groups & History Replay
Attach a group ID to track committed sequence offsets automatically. 
Late subscribers with fromBeginning: true replay missed events from their last offset without duplicates.

```ts
import { EventEngine } from "@synergy-js/chrono-bus"

const bus = new EventEngine(500)

await bus.emit("user:created", { id: "u1" })
await bus.emit("user:updated", { id: "u1" })

// Late worker catches up on missed "user:*" events automatically
const disconnect = bus.on(
	"user:*",
	async (payload, meta) => {
		console.log(`Processed #${meta.id} (replayed=${Boolean(meta.replayed)}):`, payload)
	},
	{ group: "billing-worker", fromBeginning: true },
)

disconnect()

// Manual replay filter (by pattern, sequence ID, or trailing limit)
await bus.replay({ event: "user:*", sinceId: 1, limit: 5 })
```

## Native for await...of Async Streams

Consume event streams using standard JavaScript async iteration. 
Breaking out of the loop or aborting an AbortSignal automatically unsubscribes and cleans up resources.

```ts
import { events } from "@synergy-js/chrono-bus"

const controller = new AbortController()

for await (const { meta, payload } of events.stream<{ status: string }>("job:*", {
	group: "job-monitor",
	replay: true,
	signal: controller.signal,
})) {
	console.log(`[${meta.event}]`, payload)
	if (payload.status === "complete") {
		break // Automatically unsubscribes
	}
}
```

## NATS-Style Request / Reply RPC
Decouple callers from service implementations with typed request/reply and automatic timeouts.

```ts
import { events } from "@synergy-js/chrono-bus"

// Register a responder
const off = events.respond<{ id: string }, { id: string; role: string }>(
	"auth:get-user",
	async (req) => ({ id: req.id, role: "admin" }),
)

// Await the response from anywhere (default timeout: 5000ms)
const user = await events.request<{ id: string }, { id: string; role: string }>(
	"auth:get-user",
	{ id: "usr_42" },
	{ timeoutMs: 2000 },
)

off()
```

## Dead-Letter Queue ($dead-letter & retryDeadLetters)
If a listener throws or rejects, emit() isolates the failure, records it in the dead-letter buffer, 
and emits a "$dead-letter" event.
```ts
import { events, type DeadLetterEvent } from "@synergy-js/chrono-bus"

events.on<DeadLetterEvent>("\$dead-letter", (dlq) => {
	console.error(`Failed event "${dlq.originalMeta.event}" (#${dlq.originalMeta.id}):`, dlq.error)
})

// Inspect buffered failures or re-drive them once the downstream issue is resolved
const failures = events.inspectDeadLetters()
const retriedCount = await events.retryDeadLetters()
```

## Stage 3 Class Method Decorators
Requires TC39 Stage 3 decorators ("experimentalDecorators": false / omitted in tsconfig.json).
```ts
import { Debounce, events, On, Respond, Retry, type EventMeta } from "@synergy-js/chrono-bus"

class OrderService {
	// Subscribes on `new OrderService()`, tracks group offset, and retries 3x on error
	@On("order:*", { group: "order-service", fromBeginning: true })
	@Retry(3, 100)
	async onOrder(payload: unknown, meta: EventMeta) {
		console.log("Handling order:", meta.event, payload)
	}

	// Coalesces rapid bursts until 150ms of quiet
	@On("search:input")
	@Debounce(150)
	async onSearch(payload: { query: string }) {
		console.log("Searching:", payload.query)
	}

	// Registers RPC responder on instantiation
	@Respond<{ id: string }, { ok: boolean }>("order:cancel")
	async cancelOrder(req: { id: string }) {
		return { ok: true }
	}
}

new OrderService()
```

## API Reference
|Export|Description|
|---|---|
|events      | Default shared EventEngine singleton (maxHistory = 1000, maxDeadLetters = 200).        |
|new EventEngine(maxHistory?, maxDeadLetters?)| Creates an isolated event bus instance.|
|engine.on(pattern, fn, options?)| Subscribes to an exact topic or wildcard ("user:*", "*") with optional group & fromBeginning|
|engine.once(pattern, fn)| Subscribes to a single matching event and auto-unsubscribes.|
|engine.onMany(hooks, options?)| Batch-registers a map of event listeners and returns a single teardown function.| 
|engine.emit(event, payload?)| Records the event and awaits all matching listeners concurrently (Promise.all)|
|engine.emitSerial(event, payload?)| Records the event and awaits matching listeners sequentially in registration order.|
|engine.stream(pattern, options?)| Returns an AsyncIterableIterator<StoredEvent<T>> for for await...of consumption|
|engine.respond(topic, handler)| Registers an RPC responder function for topic|
|engine.request(topic, payload?, options?)| Sends an RPC request and awaits the responder's return value (with timeoutMs).|
|engine.replay(filter?)| Re-dispatches buffered events matching { event, sinceId, limit } with replayed: true|
|engine.inspect() / engine.clearHistory() | Inspects or clears the main event RingBuffer|
| engine.inspectDeadLetters() / engine.retryDeadLetters()| Inspects or re-drives failed events captured in the dead-letter queue |
| engine.getOffset(group) / engine.resetOffset(group)| Reads or resets a consumer group's committed sequence offset|
| @On(pattern, optionsOrEngine?)| Method decorator binding a method on class construction|
| @Respond(topic, engine?)| Method decorator registering an RPC responder on class construction |
| @Retry(attempts?, delayMs?) | Method decorator retrying rejected async calls with delay backoff. |
| @Debounce(waitMs?) | Stage 3 method decorator coalescing rapid calls until waitMs of inactivity. |
| new RingBuffer(capacity)| Fixed-size circular buffer (push, toArray, clear, size) |