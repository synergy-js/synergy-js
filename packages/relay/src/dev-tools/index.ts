import { adoptIn } from "@synergy-js/prism"
import { badge, btn, row, styles, tabBtn } from "./styles.ts"
import type { EventEngine } from "../engine.ts"
import type { StoredEvent } from "../types.ts"

export interface DevtoolsOptions {
	/** Start with the drawer expanded (default: false) */
	defaultOpen?: boolean
	/** Expose bus on `window.__CHRONO_BUS__` (default: true) */
	exposeGlobal?: boolean
}

type DevtoolsTab = "events" | "groups" | "topics"

const el = <K extends keyof HTMLElementTagNameMap>(
	tag: K,
	props: { className?: string; text?: string; onClick?: () => void } = {},
	children: HTMLElement[] = [],
): HTMLElementTagNameMap[K] => {
	const node = document.createElement(tag)
	if (props.className) node.className = props.className
	if (props.text !== undefined) node.textContent = props.text
	if (props.onClick) node.addEventListener("click", props.onClick)
	for (const child of children) node.appendChild(child)
	return node
}

export const attachDevtools = (
	bus: EventEngine,
	options: DevtoolsOptions = {},
): (() => void) => {
	if (typeof document === "undefined") {
		return () => {}
	}

	if (options.exposeGlobal !== false) {
		;(window as unknown as Record<string, unknown>).__CHRONO_BUS__ = bus
	}

	const host = el("div", { className: styles.host })
	host.id = "chrono-bus-devtools"
	const shadow = host.attachShadow({ mode: "open" })
	adoptIn(shadow)

	let isOpen = options.defaultOpen ?? false
	let activeTab: DevtoolsTab = "events"
	let selectedEvent: StoredEvent | null = null
	let filterText = ""

	const render = () => {
		const stats = bus.stats()
		const groupEntries = Object.entries(stats.offsets)
		const eventsList = bus
			.inspect()
			.filter((e) => !filterText || e.meta.event.toLowerCase().includes(filterText.toLowerCase()))
			.reverse()

		if (!isOpen) {
			const badges = [
				el("span", { text: "⚡ chrono-bus" }),
				el("span", { className: badge({ tone: "info" }), text: String(stats.historySize) }),
			]
			if (stats.deadLetterCount > 0) {
				badges.push(
					el("span", {
						className: badge({ tone: "danger" }),
						text: `DLQ: ${stats.deadLetterCount}`,
					}),
				)
			}
			shadow.replaceChildren(
				el("button", {
					className: styles.pill,
					onClick: () => {
						isOpen = true
						render()
					},
				}, badges),
			)
			return
		}

		const tabs = (
			[
				["events", `Events (${stats.historySize})`],
				["groups", `Consumers (${groupEntries.length})`],
				["topics", `Topics & RPC (${stats.topics.length + stats.responders.length})`],
			] as const
		).map(([id, label]) =>
			el("button", {
				className: tabBtn({ active: activeTab === id ? "true" : "false" }),
				text: label,
				onClick: () => {
					activeTab = id
					render()
				},
			}),
		)

		const controlButtons: HTMLElement[] = []
		if (activeTab === "events") {
			const filterInput = el("input", { className: styles.input })
			filterInput.placeholder = "Filter topic..."
			filterInput.value = filterText
			filterInput.addEventListener("input", () => {
				filterText = filterInput.value
				render()
				const next = shadow.querySelector("input")
				next?.focus()
				next?.setSelectionRange(filterText.length, filterText.length)
			})
			controlButtons.push(filterInput)
		}

		if (stats.deadLetterCount > 0) {
			controlButtons.push(
				el("button", {
					className: btn({ tone: "danger" }),
					text: `Retry DLQ (${stats.deadLetterCount})`,
					onClick: () => void bus.retryDeadLetters().then(render),
				}),
			)
		}

		controlButtons.push(
			el("button", {
				className: btn({ tone: "neutral" }),
				text: "Clear",
				onClick: () => {
					bus.clearHistory()
					selectedEvent = null
					render()
				},
			}),
			el("button", {
				className: btn({ tone: "neutral" }),
				text: "✕",
				onClick: () => {
					isOpen = false
					render()
				},
			}),
		)

		let mainContent: HTMLElement

		if (activeTab === "groups") {
			const groupCards =
				groupEntries.length === 0
					? [el("span", { className: styles.seq, text: "No active consumer groups registered." })]
					: groupEntries.map(([group, offset]) => {
						const lag = Math.max(0, stats.seq - offset)
						return el("div", { className: styles.cardRow }, [
							el("div", { className: styles.cardMeta }, [
								el("strong", { text: group }),
								el("span", {
									className: styles.seq,
									text: `Offset: #${offset} / #${stats.seq}`,
								}),
							]),
							el("div", { className: styles.cardMeta }, [
								el("span", {
									className: badge({ tone: lag === 0 ? "success" : "warn" }),
									text: lag === 0 ? "Caught up" : `Lag: ${lag}`,
								}),
								el("button", {
									className: btn({ tone: "neutral" }),
									text: "Reset Offset",
									onClick: () => {
										bus.resetOffset(group)
										render()
									},
								}),
							]),
						])
					})

			mainContent = el("div", { className: styles.singlePane }, [
				el("div", { className: styles.sectionTitle, text: "Consumer Group Offsets & Lag" }),
				el("div", { className: styles.cardList }, groupCards),
			])
		} else if (activeTab === "topics") {
			const topicCards =
				stats.topics.length === 0
					? [el("span", { className: styles.seq, text: "No active topic subscriptions." })]
					: stats.topics.map((t) =>
						el("div", { className: styles.cardRow }, [
							el("strong", { className: styles.eventName, text: t.pattern }),
							el("span", {
								className: badge({ tone: "info" }),
								text: `${t.subscribers} sub${t.subscribers === 1 ? "" : "s"}`,
							}),
						]),
					)

			const responderCards =
				stats.responders.length === 0
					? [el("span", { className: styles.seq, text: "No @Respond RPC handlers registered." })]
					: stats.responders.map((topic) =>
						el("div", { className: styles.cardRow }, [
							el("strong", { className: styles.eventName, text: topic }),
							el("span", { className: badge({ tone: "success" }), text: "RPC Active" }),
						]),
					)

			mainContent = el("div", { className: styles.singlePane }, [
				el("div", { className: styles.sectionTitle, text: "Subscribed Topic Patterns" }),
				el("div", { className: styles.cardList }, topicCards),
				el("div", { className: styles.sectionTitle, text: "Registered RPC Responders" }),
				el("div", { className: styles.cardList }, responderCards),
			])
		} else {
			const rowNodes = eventsList.map((entry) => {
				const isSelected = selectedEvent?.meta.id === entry.meta.id
				const isError = entry.meta.event === "$dead-letter"
				const cells = [
					el("span", { className: styles.seq, text: `#${entry.meta.id}` }),
					el("span", { className: styles.eventName, text: entry.meta.event }),
				]
				if (entry.meta.replayed) {
					cells.push(el("span", { className: styles.replayTag, text: "REPLAY" }))
				}
				return el(
					"div",
					{
						className: row({
							active: isSelected ? "true" : "false",
							error: isError ? "true" : "false",
						}),
						onClick: () => {
							selectedEvent = entry
							render()
						},
					},
					cells,
				)
			})

			const detailChildren: HTMLElement[] = selectedEvent
				? [
					el("div", { className: styles.detailHeader }, [
						el("strong", { text: `#${selectedEvent.meta.id} ${selectedEvent.meta.event}` }),
						el("button", {
							className: btn({ tone: "neutral" }),
							text: "↻ Replay Event",
							onClick: () => {
								if (!selectedEvent) return
								void bus.replay({
									event: selectedEvent.meta.event,
									sinceId: selectedEvent.meta.id,
									limit: 1,
								})
							},
						}),
					]),
					el("pre", {
						className: styles.pre,
						text: JSON.stringify(
							{ meta: selectedEvent.meta, payload: selectedEvent.payload },
							null,
							2,
						),
					}),
				]
				: [el("span", { className: styles.seq, text: "Select an event to inspect payload or replay." })]

			mainContent = el("div", { className: styles.body }, [
				el("div", { className: styles.list }, rowNodes),
				el("div", { className: styles.detail }, detailChildren),
			])
		}

		const panel = el("div", { className: styles.panel }, [
			el("div", { className: styles.header }, [
				el("div", { className: styles.titleGroup }, [
					el("span", { className: styles.title, text: "⚡ chrono-bus" }),
					...tabs,
				]),
				el("div", { className: styles.controls }, controlButtons),
			]),
			mainContent,
			el("div", { className: styles.stats }, [
				el("div", { className: styles.statsLeft }, [
					el("span", { text: `Seq: #${stats.seq}` }),
					el("span", { text: `Topics: ${stats.topics.length}` }),
					el("span", { text: `Responders: ${stats.responders.length}` }),
					el("span", { text: `Groups: ${groupEntries.length}` }),
				]),
				el("span", { text: `DLQ: ${stats.deadLetterCount}` }),
			]),
		])

		shadow.replaceChildren(panel)
	}

	const off = bus.on("*", () => render())

	document.body.appendChild(host)
	render()

	return () => {
		off()
		host.remove()
	}
}
