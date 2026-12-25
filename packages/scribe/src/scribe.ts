import { consoleTransport, } from "./transports.ts"
import {
	type LogLevel,
	type LogPayload,
	type LogTransport,
	logWeights,
} from "./types.ts"

// Cached ISO timestamp per millisecond (eliminates V8 Date.toISOString() bottleneck)
let cachedMs = 0
let cachedIso = ""
const nowIso = (): string => {
	const now = Date.now()
	if (now !== cachedMs) {
		cachedMs = now
		cachedIso = new Date(now).toISOString()
	}
	return cachedIso
}

export class Scribe {
	private readonly _context: string | undefined
	private readonly _transports: readonly LogTransport[]
	private readonly _minWeight: number

	constructor(
		context?: string,
		transports: readonly LogTransport[] = [consoleTransport()],
		level: LogLevel = "info",
	) {
		this._context = context
		this._transports = transports
		this._minWeight = logWeights[level]
	}

	public child(name: string, level?: LogLevel): Scribe {
		if (!name || name.trim() === "") return this
		const nextContext = this._context ? `${this._context}::${name}` : name
		return new Scribe(
			nextContext,
			this._transports,
			level ?? (Object.keys(logWeights).find((k) => logWeights[k as LogLevel] === this._minWeight) as LogLevel),
		)
	}

	public trace(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 0) this._write("trace", msg, args)
	}

	public debug(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 1) this._write("debug", msg, args)
	}

	public info(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 2) this._write("info", msg, args)
	}

	public success(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 2) this._write("success", msg, args)
	}

	public warn(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 3) this._write("warn", msg, args)
	}

	public error(msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 4) this._write("error", msg, args)
	}

	public badge(label: string, msg: string, ...args: unknown[]): void {
		if (this._minWeight <= 2) this._write("info", msg, args, undefined, label)
	}

	public time(label: string, level: Exclude<LogLevel, "silent"> = "info"): (finalMsg?: string) => number {
		const start = performance.now()
		return (finalMsg?: string) => {
			const durationMs = Math.round((performance.now() - start) * 100) / 100
			if (this._minWeight <= logWeights[level]) {
				this._write(level, finalMsg ?? label, [], durationMs)
			}
			return durationMs
		}
	}

	private _write(
		level: Exclude<LogLevel, "silent">,
		message: string,
		args: unknown[],
		durationMs?: number,
		badge?: string,
	): void {
		if (this._transports.length === 0) return

		const payload: LogPayload = {
			level,
			timestamp: nowIso(),
			context: this._context,
			message,
			args: args.length ? args : undefined,
			durationMs,
		}

		for (let i = 0; i < this._transports.length; i++) {
			this._transports[i]!(payload)
		}
	}
}

//export const log = new Scribe()
