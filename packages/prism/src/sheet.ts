import { trySync } from "@synergy-js/verdict" // or your local workspace path

let atomId = 0
let themeId = 0

// "background-color:red" -> "prism-0"
export const atomCache: Map<string, string> = new Map<string, string>()

// "prism-0" -> "background-color"
export const classToSlot: Map<string, string> = new Map<string, string>()

const isBrowser = typeof document !== "undefined" && typeof CSSStyleSheet !== "undefined"

export const sheet: CSSStyleSheet | null = isBrowser ? new CSSStyleSheet() : null

if (isBrowser && sheet) {
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

export const nextThemeClass = (): string => `prism-theme-${(themeId++).toString(36)}`

export const insertRule = (rule: string): void => {
	if (!sheet) return
	trySync(() => sheet.insertRule(rule, sheet.cssRules.length), "CSS_INSERT_RULE_FAILED")
}

export const getOrInsertAtom = (
	slot: string,
	value: string | number,
	buildRule: (className: string) => string,
): string => {
	const cacheKey = `${slot}:${value}`
	let className = atomCache.get(cacheKey)

	if (!className) {
		className = `prism-${(atomId++).toString(36)}`
		atomCache.set(cacheKey, className)
		classToSlot.set(className, slot)
		insertRule(buildRule(className))
	}

	return className
}

export const adoptIn = (target: Document | ShadowRoot = document): void => {
	if (sheet && !target.adoptedStyleSheets.includes(sheet)) {
		target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet]
	}
}
