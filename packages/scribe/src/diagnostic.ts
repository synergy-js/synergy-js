import { Err, isAppError, type AppError } from "@synergy-js/verdict"
import { colors } from "./colors.ts"

export interface DiagnosticOptions {
	showOrigin?: boolean
}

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
	if (!(cause instanceof Error) || !cause.stack) return undefined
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
		} else if (typeof current === "object" && "message" in current) {
			chain.push(String((current as { message: unknown }).message))
			current = (current as { cause?: unknown }).cause
		} else {
			chain.push(String(current))
			break
		}
	}

	return chain
}

export const isDiagnosticError = (val: unknown): val is AppError | Err<AppError> =>
	isAppError(val) || (val instanceof Err && isAppError(val.error))

/**
 * Render an `AppError` or Verdict `Err<AppError>` as a colored Rust-style diagnostic.
 */
export const formatError = (
	input: AppError | Err<AppError>,
	options?: DiagnosticOptions,
): string => {
	const error = input instanceof Err ? input.error : input
	const out: string[] = []

	out.push(`${colors.bold.red(`error[${error.code}]`)}${colors.bold(`: ${error.message}`)}`)

	if (options?.showOrigin !== false) {
		const origin = error.origin ?? extractSingleOrigin(error.cause)
		if (origin) {
			out.push(`  ${colors.bold.blue("-->")} ${colors.dim(origin)}`)
		}
	}

	const causes = collectCauses(error.cause).filter((msg) => msg && msg !== error.message)
	if (causes.length > 0) {
		out.push(`   ${colors.bold.blue("|")}`)
		out.push(`   ${colors.bold.yellow("= caused by:")}`)
		for (let i = 0; i < causes.length; i++) {
			out.push(`       ${colors.dim(`${i}:`)} ${causes[i]}`)
		}
	}

	if (error.context && Object.keys(error.context).length > 0) {
		const pairs = Object.entries(error.context)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
			.join(", ")
		if (pairs) {
			out.push(`   ${colors.bold.blue("= note:")} ${pairs}`)
		}
	}

	if (error.note) {
		out.push(`   ${colors.bold.blue("= note:")} ${error.note}`)
	}
	if (error.help) {
		out.push(`   ${colors.bold.cyan("= help:")} ${error.help}`)
	}

	return out.join("\n")
}
