import {
	Debounce,
	EventEngine,
	On,
	Respond,
	Retry,
	type DeadLetterEvent,
	type EventMeta,
} from "../src"

const bus = new EventEngine()

// ============================================================================
// 2. NATS-Style Request / Reply RPC (`@Respond` + `bus.request()`)
// ============================================================================
class UserService {
	private users = new Map([
		["u1", { id: "u1", name: "Alice", email: "alice@example.com" }],
	])

	// Registers RPC handler automatically when `new UserService()` runs
	@Respond<{ id: string }, { id: string; name: string; email: string }>("user:get", bus)
	async getUser(req: { id: string }) {
		const user = this.users.get(req.id)
		if (!user) {
			throw new Error(`User ${req.id} not found`)
		}
		return user
	}
}

new UserService()

// Call it from anywhere without importing UserService directly:
const user = await bus.request<{ id: string }, { name: string }>("user:get", { id: "u1" })

if(user.isOk()) {
	console.log("RPC Response:", user.value.name) // -> "Alice"
}


// ============================================================================
// 3. Declarative Class Workers (`@On`, `@Retry`, `@Debounce`, Wildcards)
// ============================================================================
class OrderWorker {
	// Listens to ALL "order:*" events with Kafka-style consumer group offset tracking
	@On("order:*", { engine: bus, group: "fulfillment-group", fromBeginning: true })
	@Retry({attempts: 3, delayMs: 50}) // Automatically retries up to 3x on transient failures
	async handleOrderEvent(payload: unknown, meta: EventMeta) {
		console.log(`[Fulfillment #${meta.id}] ${meta.event}`, payload)
	}

	// Coalesces rapid typing bursts—only runs 150ms after the last "search:query"
	@On<{ text: string }>("search:query", { engine: bus })
	@Debounce(150)
	async runSearch(payload: { text: string }) {
		console.log("Debounced search executed for:", payload.text)
	}
}

// Emit an event BEFORE the worker even exists:
await bus.emit("order:created", { orderId: "ord_100", userId: "u1", total: 49.99 })

// Constructing OrderWorker automatically catches up on "ord_100" via `fromBeginning: true`!
new OrderWorker()

// ============================================================================
// 4. RxJS Replacement: Native `for await...of` Async Streams
// ============================================================================
const abortController = new AbortController()

// Start consuming "order:*" as an async stream in the background
const consumeStream = (async () => {
	for await (const { meta, payload } of bus.stream("order:*", {
		group: "analytics-stream",
		replay: true, // Replays "ord_100" first, then waits for live events
		signal: abortController.signal,
	})) {
		console.log(`[Analytics Stream #${meta.id}]`, meta.event, payload)
		if (meta.event === "order:shipped") {
			break // Automatically unsubscribes and cleans up!
		}
	}
})()

// Fire a second event—both OrderWorker and the async stream receive it (and skip ord_100)
await bus.emit("order:shipped", { orderId: "ord_100" })
await consumeStream

// ============================================================================
// 5. Dead-Letter Queue (`$dead-letter` + `retryDeadLetters()`)
// ============================================================================
let gatewayDown = true

bus.on("payment:charge", async (payload) => {
	if (gatewayDown) throw new Error("Payment gateway 503")
	console.log("Charged successfully:", payload)
})

// Listen for any handler failures across the entire bus:
bus.on<DeadLetterEvent>("$dead-letter", (dlq) => {
	console.log("Captured failed event in DLQ:", dlq.originalMeta.event, dlq.error)
})

// This fails, does NOT crash `emit()`, and routes automatically to `$dead-letter`:
await bus.emit("payment:charge", { orderId: "ord_100", amount: 49.99 })
console.log("DLQ count:", bus.getDeadLetters().length) // -> 1

// Once the gateway recovers, re-drive all failed events in one call:
gatewayDown = false
await bus.retryDeadLetters() // -> "Charged successfully: { orderId: 'ord_100', amount: 49.99 }"
