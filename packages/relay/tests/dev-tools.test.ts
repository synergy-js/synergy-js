import { describe, expect, it } from "@rstest/core"
import { EventEngine } from "../src"

// Minimal CSSOM + DOM shims must exist before @synergy-js/prism is imported,
// because its stylesheet module initializes against `document` at module load.
class MockCSSStyleSheet {
	cssRules: Array<{ cssText: string }> = []
	insertRule(rule: string, index = this.cssRules.length): number {
		this.cssRules.splice(index, 0, { cssText: rule })
		return index
	}
}

class MockElement {
	className = ""
	textContent?: string
	placeholder = ""
	value = ""
	readonly children: MockElement[] = []
	readonly listeners = new Map<string, Array<() => void>>()
	readonly adoptedStyleSheets: unknown[] = []
	shadowRoot?: MockElement
	parent?: MockElement
	removed = false

	constructor(readonly tagName: string) {}

	appendChild(child: MockElement): MockElement {
		child.parent = this
		this.children.push(child)
		return child
	}

	replaceChildren(...nodes: MockElement[]): void {
		for (const child of this.children) child.parent = undefined
		this.children.length = 0
		for (const node of nodes) this.appendChild(node)
	}

	addEventListener(type: string, listener: () => void): void {
		const list = this.listeners.get(type) ?? []
		list.push(listener)
		this.listeners.set(type, list)
	}

	dispatch(type: string): void {
		for (const fn of this.listeners.get(type) ?? []) fn()
		if (type === "click" && this.parent) this.parent.dispatch(type)
	}

	attachShadow(): MockElement {
		this.shadowRoot = new MockElement("#shadow-root")
		return this.shadowRoot
	}

	querySelector(selector: string): MockElement | undefined {
		return this.walk((node) => node.tagName === selector.toLowerCase())
	}

	findByText(text: string): MockElement | undefined {
		return this.walk((node) => node.textContent === text)
	}

	private walk(predicate: (node: MockElement) => boolean): MockElement | undefined {
		for (const child of this.children) {
			if (predicate(child)) return child
			const match = child.walk(predicate)
			if (match) return match
		}
		return undefined
	}

	focus(): void {}
	setSelectionRange(): void {}
	remove(): void {
		this.removed = true
	}
}

const body = new MockElement("body")
const globals = globalThis as unknown as Record<string, unknown>
globals.CSSStyleSheet = MockCSSStyleSheet
globals.document = {
	adoptedStyleSheets: [] as MockCSSStyleSheet[],
	body,
	createElement: (tag: string) => new MockElement(tag),
}
globals.window = {}

const { attachDevtools } = await import("../src/dev-tools/index.ts")

const resetDom = () => {
	body.replaceChildren()
	delete (globals.window as Record<string, unknown>).__RELAY__
}

describe("relay/devtools", () => {
	it("mounts a panel, exposes window.__RELAY__ by default, and cleans up on detach", async () => {
		resetDom()
		const bus = new EventEngine()
		await bus.emit("ping", { n: 1 })
		const detach = attachDevtools(bus, { defaultOpen: true })

		expect((globals.window as Record<string, unknown>).__RELAY__).toBe(bus)
		expect(body.children).toHaveLength(1)
		const shadow = body.children[0]!.shadowRoot!
		expect(shadow.findByText("⚡ relay")).toBeDefined()
		expect(shadow.findByText("Events (1)")).toBeDefined()

		detach()
		expect(body.children[0]!.removed).toBe(true)
	})

	it("honors exposeGlobal: false and starts collapsed by default", () => {
		resetDom()
		const bus = new EventEngine()
		const detach = attachDevtools(bus, { exposeGlobal: false })

		expect((globals.window as Record<string, unknown>).__RELAY__).toBeUndefined()
		const shadow = body.children[0]!.shadowRoot!
		expect(shadow.findByText("⚡ relay")).toBeDefined()
		expect(shadow.findByText("Events (0)")).toBeUndefined()
		detach()
	})

	it("renders string topic patterns and resets consumer offsets via the UI", async () => {
		resetDom()
		const bus = new EventEngine()
		bus.on("order:*", () => {}, { group: "fulfillment" })
		await bus.emit("order:created", { id: 1 })
		const detach = attachDevtools(bus, { defaultOpen: true })

		const shadow = body.children[0]!.shadowRoot!
		// DevTools attaches its own "*" listener, plus the "order:*" consumer group.
		shadow.findByText("Topics & RPC (2)")!.dispatch("click")
		expect(shadow.findByText("order:*")).toBeDefined()
		expect(shadow.findByText("Subscribed")).toBeDefined()

		shadow.findByText("Consumers (1)")!.dispatch("click")
		expect(shadow.findByText("fulfillment")).toBeDefined()
		shadow.findByText("Reset Offset")!.dispatch("click")
		await new Promise((r) => setTimeout(r, 0))
		expect(bus.stats().offsets).toEqual({})
		detach()
	})

	it("filters events and re-emits the selected event via Replay Event", async () => {
		resetDom()
		const bus = new EventEngine()
		await bus.emit("order:created", { id: 1 })
		await bus.emit("payment:failed", { id: 2 })
		const detach = attachDevtools(bus, { defaultOpen: true })

		const shadow = body.children[0]!.shadowRoot!
		const input = shadow.querySelector("input")!
		input.value = "order"
		input.dispatch("input")
		expect(shadow.findByText("payment:failed")).toBeUndefined()
		expect(shadow.findByText("order:created")).toBeDefined()

		shadow.findByText("order:created")!.dispatch("click")
		shadow.findByText("↻ Replay Event")!.dispatch("click")
		await new Promise((r) => setTimeout(r, 0))
		expect(bus.stats().historyCount).toBe(3)
		detach()
	})
})
