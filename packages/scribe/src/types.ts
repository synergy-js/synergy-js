export interface ColorFormatter {
	(text: string | number): string
	// formatting
	readonly bold: ColorFormatter
	readonly dim: ColorFormatter
	readonly italic: ColorFormatter
	readonly underline: ColorFormatter
	// foregrounds
	readonly black: ColorFormatter
	readonly red: ColorFormatter
	readonly green: ColorFormatter
	readonly yellow: ColorFormatter
	readonly blue: ColorFormatter
	readonly magenta: ColorFormatter
	readonly cyan: ColorFormatter
	readonly gray: ColorFormatter
	// backgrounds
	readonly bgBlack: ColorFormatter
	readonly bgRed: ColorFormatter
	readonly bgGreen: ColorFormatter
	readonly bgYellow: ColorFormatter
	readonly bgBlue: ColorFormatter
	readonly bgMagenta: ColorFormatter
	readonly bgCyan: ColorFormatter
}

export const codes = {
	// formatting
	bold: 1,
	dim: 2,
	italic: 3,
	underline: 4,
	// foregrounds
	black: 30,
	red: 31,
	green: 32,
	yellow: 33,
	blue: 34,
	magenta: 35,
	cyan: 96,
	gray: 90,
	// backgrounds
	bgBlack: 40,
	bgRed: 41,
	bgGreen: 42,
	bgYellow: 43,
	bgBlue: 44,
	bgMagenta: 45,
	bgCyan: 46,
} as const

export interface LogPayload {
	level: Exclude<LogLevel, "silent">
	timestamp: string
	context?: string
	message: string
	args?: unknown[]
	durationMs?: number
}

export interface ConsoleTransportOptions {
	timestamps?: boolean
	contextStyle?: "bracket" | "pill"
}

export const logWeights: Record<LogLevel, number> = {
	trace: 0,
	debug: 1,
	info: 2,
	success: 2,
	warn: 3,
	error: 4,
	silent: 5,
} as const

export type ColorKey = keyof typeof codes

export type LogLevel = "trace" | "debug" | "info" | "success" | "warn" | "error" | "silent"

export type LogTransport = (payload: LogPayload) => void

export const ESC = "\x1b["
export const RESET = `${ESC}0m`
