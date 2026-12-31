import {
	Debounce,
	events,
	On,
	Respond,
	Retry,
	type DeadLetterEvent,
	type EventMeta,
} from "@synergy-js/chrono-bus"
import { attachDevtools } from "@synergy-js/chrono-bus/devtools"
import { createStyleSheet, createTokens, createVariants } from "@synergy-js/prism"

// 1. Mount DevTools expanded by default so you can inspect everything live
attachDevtools(events, { defaultOpen: true })

// ============================================================================
// 2. Wire Up Demo Services & Workers (@On, @Respond, @Retry, @Debounce)
// ============================================================================
class DemoPlatform {
	private orders = new Map<string, { id: string; item: string; status: string }>()

	// NATS-style RPC Responder
	@Respond<{ id: string }, { id: string; user: string; tier: string }>("user:lookup")
	async lookupUser(req: { id: string }) {
		await new Promise((r) => setTimeout(r, 80)) // Simulate DB latency
		return { id: req.id, user: "mpayne", tier: "architect" }
	}

	// Kafka-style consumer group catching all "order:*" events + retrying transient errors
	@On<{ id: string; item?: string }>("order:*", { group: "fulfillment-worker", fromBeginning: true })
	@Retry(2, 50)
	async handleOrder(payload: { id: string; item?: string }, meta: EventMeta) {
		if (meta.event === "order:created" && payload.item) {
			this.orders.set(payload.id, { id: payload.id, item: payload.item, status: "processing" })
		} else if (meta.event === "order:shipped") {
			const existing = this.orders.get(payload.id)
			if (existing) existing.status = "shipped"
		}
		updateFeed(`[Fulfillment #${meta.id}] ${meta.event} -> ${JSON.stringify(payload)}`)
	}

	// Debounced search handler
	@On<{ query: string }>("search:input")
	@Debounce(250)
	async handleSearch(payload: { query: string }) {
		updateFeed(`[Debounced Search] Executed query: "${payload.query}"`)
	}
}

new DemoPlatform()

// Flaky payment processor to demonstrate Dead-Letter Queue + Retry DLQ
let paymentGatewayOnline = false
events.on<{ orderId: string; amount: number }>("payment:charge", async (payload) => {
	if (!paymentGatewayOnline) {
		throw new Error("Payment Gateway 503: Upstream timeout")
	}
	updateFeed(`[Payment] Charged $${payload.amount} for ${payload.orderId}`)
})

events.on<DeadLetterEvent>("$dead-letter", (dlq) => {
	updateFeed(`[DLQ] Failed "${dlq.originalMeta.event}" (#${dlq.originalMeta.id})`)
})

// Background `for await...of` async stream watching all order events
void (async () => {
	for await (const { meta, payload } of events.stream("order:*", {
		group: "audit-stream",
		replay: true,
	})) {
		updateFeed(`[Async Stream #${meta.id}] ${meta.event} (replayed=${Boolean(meta.replayed)})`)
	}
})()

// ============================================================================
// 3. Build Sandbox UI with @synergy-js/prism
// ============================================================================
const tokens = createTokens({
	colors: {
		bg: "#09090b",
		surface: "#18181b",
		border: "#27272a",
		text: "#f4f4f5",
		muted: "#a1a1aa",
		accent: "#38bdf8",
		danger: "#ef4444",
		success: "#22c55e",
	},
})

const ui = createStyleSheet({
	page: {
		"min-height": "100vh",
		"background-color": tokens.colors.bg,
		color: tokens.colors.text,
		"font-family": "system-ui, -apple-system, sans-serif",
		padding: "28px",
		display: "flex",
		"flex-direction": "column",
		gap: "20px",
		"max-width": "760px",
	},
	heading: {
		margin: 0,
		"font-size": "20px",
		"font-weight": 700,
		color: tokens.colors.accent,
	},
	sub: {
		margin: "4px 0 0 0",
		"font-size": "13px",
		color: tokens.colors.muted,
	},
	grid: {
		display: "flex",
		"flex-wrap": "wrap",
		gap: "10px",
	},
	feed: {
		"background-color": tokens.colors.surface,
		border: `1px solid ${tokens.colors.border}`,
		"border-radius": "8px",
		padding: "12px",
		"font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
		"font-size": "12px",
		"min-height": "140px",
		"max-height": "220px",
		"overflow-y": "auto",
		display: "flex",
		"flex-direction": "column",
		gap: "6px",
	},
})

const actionBtn = createVariants({
	base: {
		padding: "9px 14px",
		"border-radius": "6px",
		border: `1px solid ${tokens.colors.border}`,
		"background-color": tokens.colors.surface,
		color: tokens.colors.text,
		"font-size": "13px",
		"font-weight": 500,
		cursor: "pointer",
		"&:hover": { "border-color": tokens.colors.accent },
	},
	variants: {
		tone: {
			default: {},
			danger: { "border-color": tokens.colors.danger, color: "#fca5a5" },
			success: { "border-color": tokens.colors.success, color: "#86efac" },
		},
	},
	defaultVariants: { tone: "default" },
})

document.body.style.margin = "0"
const page = document.createElement("div")
page.className = ui.page

const header = document.createElement("div")
const h1 = document.createElement("h1")
h1.className = ui.heading
h1.textContent = "⚡ @synergy-js/chrono-bus Sandbox"
const p = document.createElement("p")
p.className = ui.sub
p.textContent = "Trigger events, bursts, NATS RPC calls, and DLQ failures—watch them live in the DevTools panel below."
header.append(h1, p)

const controls = document.createElement("div")
controls.className = ui.grid

const feed = document.createElement("div")
feed.className = ui.feed

function updateFeed(line: string) {
	const row = document.createElement("div")
	row.textContent = `${new Date().toLocaleTimeString()}  ${line}`
	feed.prepend(row)
}

const addBtn = (label: string, tone: "default" | "danger" | "success", onClick: () => void) => {
	const button = document.createElement("button")
	button.className = actionBtn({ tone })
	button.textContent = label
	button.addEventListener("click", onClick)
	controls.appendChild(button)
}

let orderCounter = 100
addBtn("1. Emit order:created", "default", () => {
	const id = `ord_${++orderCounter}`
	void events.emit("order:created", { id, item: "Lattice Pro License" })
})

addBtn("2. Emit order:shipped", "default", () => {
	void events.emit("order:shipped", { id: `ord_${orderCounter}` })
})

addBtn("3. Burst 5x search:input (Debounce)", "default", () => {
	for (const query of ["c", "ch", "chr", "chro", "chrono-bus"]) {
		void events.emit("search:input", { query })
	}
})

addBtn("4. RPC request user:lookup", "default", async () => {
	const profile = await events.request<{ id: string }, { user: string; tier: string }>(
		"user:lookup",
		{ id: "usr_1" },
	)
	updateFeed(`[RPC Response] ${profile.user} (${profile.tier})`)
})

addBtn("5. Trigger Failing Payment (DLQ)", "danger", () => {
	paymentGatewayOnline = false
	void events.emit("payment:charge", { orderId: `ord_${orderCounter}`, amount: 149 })
})

addBtn("6. Restore Payment Gateway", "success", () => {
	paymentGatewayOnline = true
	updateFeed("[System] Payment gateway restored — hit 'Retry DLQ' in DevTools!")
})

page.append(header, controls, feed)
document.body.appendChild(page)
