# @synergy-js/prism

Zero-overhead atomic CSS-in-JS engine built on constructable stylesheets (`CSSStyleSheet`), 
deterministic last-wins slot merging (`cx`), native CSS custom property tokens, and type-safe variant recipes.

## Core Architecture

- **Atomic Deduplication (`atomCache`)**: Each unique declaration (e.g. `background-color:red`) is inserted into the stylesheet once (`prism-0`, `prism-1`, ...) and reused across every component—keeping stylesheet size O(unique declarations) instead of O(components).
- **Constructable Stylesheets (`document.adoptedStyleSheets`)**: Rules are injected directly into a shared native `CSSStyleSheet` instance with zero `<style>` tag DOM mutations.
- **Deterministic Last-Wins Merging (`cx`)**: Tracks property slots (`prism-0 -> "background-color"`, `":hover|background-color"`, `"@media ...|padding"`) so later classes reliably override earlier ones regardless of CSSOM insertion order.
- **Zero-Runtime Design Tokens (`createTokens` & `createOverride`)**: Emits `:root` CSS variables (`--prism-*`) and scoped `.prism-theme-*` override classes so theme switching happens natively in CSS.
- **Type-Safe Variant Recipes (`createVariants`)**: CVA / Vanilla-Extract style recipes compiled directly into atomic classes with strict TypeScript inference.
- **Full `csstype` Autocomplete**: Supports hyphenated CSS properties, custom properties (`--*`), pseudo-selectors (`&:hover`, `&:focus-visible`, etc.), and nested `@media` / at-rules.

## Notes
Prism is designed to be a purely client-side library and is **NOT** SSR compatible

## Installation

```bash
pnpm add @synergy-js/prism
```
## Features
### Design Tokens & Scoped Theme Overrides

Define design tokens with createTokens to emit :root variables and receive typed var(--prism-...) references. Create scoped overrides with `createOverride`.
```ts
import { createTokens, createOverride } from "@synergy-js/prism"

export const tokens = createTokens({
	colors: {
		primary: "#2563eb",
		primaryHover: "#1d4ed8",
		surface: "#ffffff",
		text: "#09090b",
	},
	space: {
		sm: "0.5rem",
		md: "1rem",
		lg: "1.5rem",
	},
	radius: {
		md: "6px",
	},
})

// Emits `.prism-theme-0 { --prism-colors-surface: #09090b; --prism-colors-text: #fafafa }`
export const darkTheme = createOverride(tokens, {
	colors: {
		surface: "#09090b",
		text: "#fafafa",
	},
})

```


### Atomic Stylesheets

Create atomic class sets with createStyleSheet, including pseudo-selectors, descendant selectors, and @media queries.
```ts
import { createStyleSheet } from "@synergy-js/prism"
import { tokens } from "./tokens"

const styles = createStyleSheet({
	card: {
		"background-color": tokens.colors.surface,
		color: tokens.colors.text,
		padding: tokens.space.md,
		"border-radius": tokens.radius.md,
		"&:hover": {
			"background-color": tokens.colors.primaryHover,
		},
		"& > span": {
			"font-weight": 700,
		},
		"@media (min-width: 768px)": {
			padding: tokens.space.lg,
		},
	},
})

// Apply directly to elements:
// <div class={styles.card}>...</div>
```
### Deterministic Class Merging (cx)
Combine multiple atomic class strings safely. Later arguments always win per CSS property/pseudo/at-rule slot, while non-atomic passthrough classes are preserved.
```ts
import { createStyleSheet, cx } from "@synergy-js/prism"

const styles = createStyleSheet({
	base: { "background-color": "royalblue", color: "white" },
	override: { "background-color": "crimson" },
})

// Resolves cleanly to the `crimson` background atom + `white` color atom
const className = cx("external-class", styles.base, false, styles.override)
```

### Variant Recipes (createVariants & VariantOf)
```ts
import { createVariants, type VariantOf } from "@synergy-js/prism"

const button = createVariants({
	base: {
		display: "inline-flex",
		"align-items": "center",
		"border-radius": "6px",
		"font-weight": 500,
		cursor: "pointer",
	},
	variants: {
		tone: {
			primary: {
				"background-color": "#2563eb",
				color: "#ffffff",
				"&:hover": { "background-color": "#1d4ed8" },
			},
			danger: {
				"background-color": "#dc2626",
				color: "#ffffff",
				"&:hover": { "background-color": "#b91c1c" },
			},
		},
		size: {
			sm: { padding: "4px 10px", "font-size": "13px" },
			lg: { padding: "10px 20px", "font-size": "16px" },
		},
	},
	defaultVariants: {
		tone: "primary",
		size: "sm",
	},
})

export type ButtonVariants = VariantOf<typeof button>

// Usage:
button() // Default: tone="primary", size="sm"
button({ tone: "danger", size: "lg" })
button({ tone: "primary", class: "custom-margin" })
```

## API Reference

|Export | Description |
|:--- | :---: |
|createStyleSheet(styles) | Compiles a record of style rules into deduplicated atomic class strings (prism-*). |
|cx(...inputs) | Merges class strings deterministically by property/pseudo/at-rule slot (classToSlot). |
|createTokens(tokens) | Injects :root CSS custom properties (--prism-*) and returns typed var(...) references. |
|createOverride(tokens, overrides) | Injects a scoped .prism-theme-* class overriding a subset of token values.|
|createVariants(config) |Compiles base, variants, and defaultVariants into a type-safe recipe function |
| VariantOf<T>| Utility type extracting the props interface from a createVariants recipe function.|
| sheet / atomCache / classToSlot|Low-level CSSStyleSheet instance and internal lookup maps for inspection or testing.|