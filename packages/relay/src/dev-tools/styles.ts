import {
	createStyleSheet,
	createTokens,
	createVariants,
} from "@synergy-js/prism"

export const tokens = createTokens({
	colors: {
		bg: "#09090b",
		surface: "#18181b",
		surfaceHover: "#27272a",
		border: "#3f3f46",
		text: "#f4f4f5",
		muted: "#a1a1aa",
		accent: "#38bdf8",
		danger: "#dc2626",
		dangerText: "#fca5a5",
		purple: "#c084fc",
		success: "#16a34a",
		warn: "#d97706",
	},
})

export const styles = createStyleSheet({
	host: {
		all: "initial",
		position: "fixed",
		bottom: "14px",
		right: "14px",
		"z-index": 2147483647,
		"font-family": "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
		"font-size": "12px",
		color: tokens.colors.text,
	},
	pill: {
		"background-color": tokens.colors.surface,
		color: tokens.colors.text,
		border: `1px solid ${tokens.colors.border}`,
		"border-radius": "999px",
		padding: "7px 14px",
		cursor: "pointer",
		display: "flex",
		"align-items": "center",
		gap: "8px",
		"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.45)",
		"&:hover": { "border-color": tokens.colors.accent },
	},
	panel: {
		width: "740px",
		"max-width": "95vw",
		height: "420px",
		"background-color": tokens.colors.bg,
		border: `1px solid ${tokens.colors.border}`,
		"border-radius": "10px",
		display: "flex",
		"flex-direction": "column",
		overflow: "hidden",
		"box-shadow": "0 20px 50px rgba(0, 0, 0, 0.7)",
	},
	header: {
		display: "flex",
		"align-items": "center",
		"justify-content": "space-between",
		padding: "8px 12px",
		"background-color": tokens.colors.surface,
		"border-bottom": `1px solid ${tokens.colors.border}`,
		gap: "8px",
	},
	titleGroup: {
		display: "flex",
		"align-items": "center",
		gap: "8px",
	},
	title: {
		"font-weight": 700,
		color: tokens.colors.accent,
	},
	controls: {
		display: "flex",
		"align-items": "center",
		gap: "6px",
	},
	input: {
		"background-color": tokens.colors.bg,
		border: `1px solid ${tokens.colors.border}`,
		color: tokens.colors.text,
		"border-radius": "5px",
		padding: "4px 8px",
		"font-size": "11px",
		outline: "none",
		"&:focus": { "border-color": tokens.colors.accent },
	},
	body: {
		display: "grid",
		"grid-template-columns": "1.1fr 1fr",
		flex: 1,
		overflow: "hidden",
	},
	singlePane: {
		flex: 1,
		overflow: "auto",
		padding: "12px",
		display: "flex",
		"flex-direction": "column",
		gap: "12px",
	},
	sectionTitle: {
		"font-size": "11px",
		"font-weight": 700,
		color: tokens.colors.muted,
		"text-transform": "uppercase",
		"letter-spacing": "0.05em",
	},
	cardList: {
		display: "flex",
		"flex-direction": "column",
		gap: "6px",
	},
	cardRow: {
		display: "flex",
		"align-items": "center",
		"justify-content": "space-between",
		padding: "8px 12px",
		"background-color": tokens.colors.surface,
		border: `1px solid ${tokens.colors.border}`,
		"border-radius": "6px",
		gap: "10px",
	},
	cardMeta: {
		display: "flex",
		"align-items": "center",
		gap: "10px",
	},
	list: {
		"overflow-y": "auto",
		"border-right": `1px solid ${tokens.colors.border}`,
	},
	detail: {
		padding: "10px",
		overflow: "auto",
		display: "flex",
		"flex-direction": "column",
		gap: "8px",
	},
	detailHeader: {
		display: "flex",
		"justify-content": "space-between",
		"align-items": "center",
		gap: "8px",
	},
	pre: {
		margin: 0,
		"white-space": "pre-wrap",
		"word-break": "break-word",
		color: tokens.colors.muted,
		"font-size": "11px",
	},
	seq: {
		color: tokens.colors.muted,
		"min-width": "34px",
	},
	eventName: {
		flex: 1,
		overflow: "hidden",
		"text-overflow": "ellipsis",
		"white-space": "nowrap",
	},
	replayTag: {
		color: tokens.colors.purple,
		"font-size": "10px",
		"font-weight": 700,
	},
	stats: {
		padding: "6px 12px",
		"background-color": tokens.colors.surface,
		"border-top": `1px solid ${tokens.colors.border}`,
		color: tokens.colors.muted,
		"font-size": "11px",
		display: "flex",
		"justify-content": "space-between",
	},
	statsLeft: {
		display: "flex",
		gap: "16px",
	},
})

export const tabBtn = createVariants({
	base: {
		"border-radius": "5px",
		padding: "3px 8px",
		"font-size": "11px",
		cursor: "pointer",
		border: "1px solid transparent",
		"background-color": "transparent",
		color: tokens.colors.muted,
		"&:hover": { color: tokens.colors.text },
	},
	variants: {
		active: {
			true: {
				"background-color": tokens.colors.surfaceHover,
				"border-color": tokens.colors.border,
				color: tokens.colors.accent,
				"font-weight": 700,
			},
			false: {},
		},
	},
	defaultVariants: { active: "false" },
})

export const btn = createVariants({
	base: {
		"border-radius": "5px",
		padding: "4px 8px",
		"font-size": "11px",
		cursor: "pointer",
		border: `1px solid ${tokens.colors.border}`,
		"&:hover": { "background-color": tokens.colors.surfaceHover },
	},
	variants: {
		tone: {
			neutral: {
				"background-color": tokens.colors.surface,
				color: tokens.colors.text,
			},
			danger: {
				"background-color": tokens.colors.surface,
				"border-color": tokens.colors.danger,
				color: tokens.colors.dangerText,
			},
		},
	},
	defaultVariants: { tone: "neutral" },
})

export const badge = createVariants({
	base: {
		"border-radius": "999px",
		padding: "1px 7px",
		"font-size": "11px",
		"font-weight": 700,
		color: "#ffffff",
	},
	variants: {
		tone: {
			info: { "background-color": "#0284c7" },
			danger: { "background-color": tokens.colors.danger },
			success: { "background-color": tokens.colors.success },
			warn: { "background-color": tokens.colors.warn },
		},
	},
	defaultVariants: { tone: "info" },
})

export const row = createVariants({
	base: {
		display: "flex",
		"align-items": "center",
		"justify-content": "space-between",
		padding: "6px 10px",
		"border-bottom": `1px solid ${tokens.colors.surface}`,
		cursor: "pointer",
		gap: "8px",
		"&:hover": { "background-color": tokens.colors.surface },
	},
	variants: {
		active: {
			true: { "background-color": "#1e293b" },
			false: {},
		},
		error: {
			true: { color: tokens.colors.dangerText },
			false: { color: tokens.colors.accent },
		},
	},
	defaultVariants: { active: "false", error: "false" },
})
