const regexCache = new Map<string, RegExp>()

export function patternToRegex(pattern: string): RegExp {
	let cached = regexCache.get(pattern)
	if (cached) return cached

	if (pattern === "*" || pattern === "**") {
		cached = /^.+$/
	} else {
		const escaped = pattern
			.replace(/[.+^${}()|[\]\\]/g, "\\$&")
			.replace(/\*\*/g, "\u0000DOUBLE_STAR\u0000")
			.replace(/\*/g, "[^:]+")
			.replace(/\u0000DOUBLE_STAR\u0000/g, ".*")
		cached = new RegExp(`^${escaped}$`)
	}

	regexCache.set(pattern, cached)
	return cached
}

export function createEventId(): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
		return crypto.randomUUID()
	}
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
