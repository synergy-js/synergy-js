export interface ColorFormatter {
	(text: string | number): string
	readonly bold: ColorFormatter
	readonly dim: ColorFormatter
	readonly italic: ColorFormatter
	readonly underline: ColorFormatter
	readonly black: ColorFormatter
	readonly red: ColorFormatter
	readonly green: ColorFormatter
	readonly yellow: ColorFormatter
	readonly blue: ColorFormatter
	readonly magenta: ColorFormatter
	readonly cyan: ColorFormatter
	readonly gray: ColorFormatter
	readonly bgBlack: ColorFormatter
	readonly bgRed: ColorFormatter
	readonly bgGreen: ColorFormatter
	readonly bgYellow: ColorFormatter
	readonly bgBlue: ColorFormatter
	readonly bgMagenta: ColorFormatter
	readonly bgCyan: ColorFormatter
}

export const codes = {
	bold: 1,
	dim: 2,
	italic: 3,
	underline: 4,
	black: 30,
	red: 31,
	green: 32,
	yellow: 33,
	blue: 34,
	magenta: 35,
	cyan: 96,
	gray: 90,
	bgBlack: 40,
	bgRed: 41,
	bgGreen: 42,
	bgYellow: 43,
	bgBlue: 44,
	bgMagenta: 45,
	bgCyan: 46,
} as const

export const LEVEL_WEIGHT = {
	trace: 10,
	debug: 20,
	info: 30,
	success: 35,
	warn: 40,
	error: 50,
	fatal: 60,
	silent: 100,
} as const

export type ColorKey = keyof typeof codes
export type LogLevel = keyof typeof LEVEL_WEIGHT
export type ActiveLogLevel = Exclude<LogLevel, "silent">
export type LogMeta = Record<string, unknown>

export interface LogRecord {
	time: number
	timestamp: string
	level: ActiveLogLevel
	weight: number
	msg: string
	context?: string
	badge?: string
	/** Pre-serialized JSON slice from `.child({ ... })` */
	prefixJson?: string
	/** Pre-serialized JSON object from `.withCodec(...)` */
	rawMetaJson?: string
	meta?: LogMeta
	args?: unknown[]
	durationMs?: number
}

export interface ConsoleTransportOptions {
	timestamps?: boolean
	contextStyle?: "bracket" | "pill"
	showOrigin?: boolean
}

export type LogTransport = ((record: LogRecord) => void) & {
	flush?: () => void | Promise<void>
	[Symbol.dispose]?: () => void
	[Symbol.asyncDispose]?: () => Promise<void>
}

export type DisposableLogTransport = LogTransport & Disposable
export type AsyncDisposableLogTransport = LogTransport & AsyncDisposable

export const ESC: string = "\x1b["
export const RESET: string = `${ESC}0m`

export interface ScribeOptions {
	context?: string
	level?: LogLevel
	pretty?: boolean
	file?: string
	transports?: readonly LogTransport[]
	autoFlushOnExit?: boolean
}

export interface TypedLogger<T> {
	trace(data: T): void
	debug(data: T): void
	info(data: T): void
	success(data: T): void
	warn(data: T): void
	error(data: T): void
	fatal(data: T): void
}

export interface ScribeOptions {
	context?: string
	level?: LogLevel
	pretty?: boolean
	file?: string
	transports?: readonly LogTransport[]
	autoFlushOnExit?: boolean
}

export interface TypedLogger<T> {
	trace(data: T): void
	debug(data: T): void
	info(data: T): void
	success(data: T): void
	warn(data: T): void
	error(data: T): void
	fatal(data: T): void
}