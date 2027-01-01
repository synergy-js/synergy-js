import {Err} from "./err.ts"
import type {AppError, FormatErrorOptions} from "./types.ts"

const useColor = (override?: boolean): boolean =>
	override !== undefined ? override : !Boolean(process.env?.NO_COLOR)

const ansi = (code: string, text: string, enabled: boolean): string =>
	enabled ? `\x1b[${code}m${text}\x1b[0m` : text


const parseFrameOrigin = (line: string): string | undefined => {
	const trimmed = line.trim()
	if (
		!trimmed.startsWith("at ") ||
		trimmed.includes("node_modules") ||
		trimmed.includes("node:internal") ||
		trimmed.includes("bun:")
	) {
		return undefined
	}

	const openParen = trimmed.indexOf("(")
	const rawLoc =
		openParen !== -1 && trimmed.endsWith(")")
			? trimmed.slice(openParen + 1, -1)
			: trimmed.slice(3)

	return rawLoc.startsWith("file://") ? rawLoc.slice(7) : rawLoc
}

const extractSingleOrigin = (cause: unknown): string | undefined => {
	if (!(cause instanceof Error) || !cause.stack) {
		return undefined
	}
	const lines = cause.stack.split("\n")
	for (let i = 1; i < lines.length; i++) {
		const origin = parseFrameOrigin(lines[i]!)
		if (origin) return origin
	}
	return undefined
}

const collectCauses = (rootCause: unknown): string[] => {
	const chain: string[] = []
	const seen = new Set<unknown>()
	let current = rootCause

	while (current != null && !seen.has(current)) {
		seen.add(current)

		if (current instanceof AggregateError) {
			for (const sub of current.errors) {
				chain.push(sub instanceof Error ? sub.message : String(sub))
			}
			break
		}

		if (current instanceof Error) {
			chain.push(current.message)
			current = current.cause
		}
		else if (typeof current === "object" && "message" in current) {
			chain.push(String((current as { message: unknown }).message))
			current = (current as { cause?: unknown }).cause
		}
		else {
			chain.push(String(current))
			break
		}
	}

	return chain
}

/**
 * Render an `AppError` or `Err<AppError>` as a concise diagnostic.
 *
 * Includes an origin, cause chain, context, note, and help text when present.
 * ANSI colors respect `NO_COLOR` unless overridden with `options.color`.
 */
export const formatError = (input: AppError | Err<AppError>, options?: FormatErrorOptions): string => {
	const error = input instanceof Err ? input.error : input
	const c = useColor(options?.color)
	const out: string[] = []

	out.push(`${ansi("1;31", `error[${error.code}]`, c)}${ansi("1", `: ${error.message}`, c)}`)

	if (options?.showOrigin !== false) {
		const origin = error.origin ?? extractSingleOrigin(error.cause)
		if (origin) {
			out.push(`  ${ansi("1;34", "-->", c)} ${ansi("2", origin, c)}`)
		}
	}

	const causes = collectCauses(error.cause).filter((msg) => msg && msg !== error.message)
	if (causes.length > 0) {
		out.push(`   ${ansi("1;34", "|", c)}`)
		out.push(`   ${ansi("1;33", "= caused by:", c)}`)
		for (let i = 0; i < causes.length; i++) {
			out.push(`       ${ansi("2", `${i}:`, c)} ${causes[i]}`)
		}
	}

	if (error.context && Object.keys(error.context).length > 0) {
		const pairs = Object.entries(error.context)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
			.join(", ")

		if (pairs) {
			out.push(`   ${ansi("1;34", "= note:", c)} ${pairs}`)
		}
	}

	if (error.note) {
		out.push(`   ${ansi("1;34", "= note:", c)} ${error.note}`)
	}

	if (error.help) {
		out.push(`   ${ansi("1;96", "= help:", c)} ${error.help}`)
	}

	return out.join("\n")
}
