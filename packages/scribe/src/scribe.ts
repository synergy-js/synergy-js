import type { Codec } from "@synergy-js/codec"
import { Scope, SyncScope } from "@synergy-js/sentinel"
import { Err, isAppError, type AppError } from "@synergy-js/verdict"
import { consoleTransport, fileTransport } from "./transports.ts"
import {
	LEVEL_WEIGHT,
	type ActiveLogLevel,
	type LogLevel,
	type LogMeta,
	type LogRecord,
	type LogTransport, type ScribeOptions, type TypedLogger,
} from "./types.ts"

let cachedMs = 0
let cachedIso = ""
const nowIso = (now: number): string => {
	if (now !== cachedMs) {
		cachedMs = now
		cachedIso = new Date(now).toISOString()
	}
	return cachedIso
}



export class Scribe implements Disposable, AsyncDisposable {
	private readonly _context?: string
	private readonly _prefixJson?: string
	private readonly _transports: readonly LogTransport[]
	private readonly _syncScope: SyncScope
	private readonly _asyncScope: Scope
	private _minWeight: number

	constructor(
		transports: readonly LogTransport[] = [consoleTransport()],
		level: LogLevel = "info",
		context?: string,
		prefixJson?: string,
		autoFlushOnExit = false,
		parentScopes?: { sync: SyncScope; async: Scope },
	) {
		this._transports = transports
		this._minWeight = LEVEL_WEIGHT[level]
		this._context = context
		this._prefixJson = prefixJson
		this._syncScope = parentScopes?.sync ?? new SyncScope({ name: `${context ?? "scribe"}:sync` })
		this._asyncScope = parentScopes?.async ?? new Scope({ name: `${context ?? "scribe"}:async` })

		if (!parentScopes) {
			for (let i = 0; i < transports.length; i++) {
				const t = transports[i]!
				if (Symbol.dispose in t && typeof t[Symbol.dispose] === "function") {
					this._syncScope.own(t as Disposable)
				}
				if (Symbol.asyncDispose in t && typeof t[Symbol.asyncDispose] === "function") {
					this._asyncScope.own(t as AsyncDisposable)
				}
			}

			if (autoFlushOnExit) {
				const onExit = () => {
					this._syncScope.drop()
				}
				process.once("exit", onExit)
				this._syncScope.defer(() => {
					process.off("exit", onExit)
				}, "exit-listener")
			}
		}
	}

	static create(options: ScribeOptions = {}): Scribe {
		const transports: LogTransport[] = options.transports ? [...options.transports] : []

		if (!options.transports) {
			const pretty = options.pretty ?? Boolean(process.stdout?.isTTY)
			if (pretty) transports.push(consoleTransport())
			if (options.file) transports.push(fileTransport(options.file))
		}

		return new Scribe(
			transports,
			options.level ?? "info",
			options.context,
			undefined,
			options.autoFlushOnExit ?? true,
		)
	}

	child(namespaceOrBindings: string | LogMeta, bindings?: LogMeta): Scribe {
		let nextContext = this._context
		let rawBindings = bindings

		if (typeof namespaceOrBindings === "string") {
			if (namespaceOrBindings.trim()) {
				nextContext = this._context ? `${this._context}::${namespaceOrBindings}` : namespaceOrBindings
			}
		} else {
			rawBindings = namespaceOrBindings
		}

		let nextPrefix = this._prefixJson
		if (rawBindings && Object.keys(rawBindings).length > 0) {
			const encoded = JSON.stringify(rawBindings)
			const inner = encoded.length > 2 ? encoded.slice(1, -1) : ""
			if (inner) {
				nextPrefix = nextPrefix ? `${nextPrefix},${inner}` : inner
			}
		}

		const currentLevel =
			(Object.keys(LEVEL_WEIGHT).find(
				(k) => LEVEL_WEIGHT[k as LogLevel] === this._minWeight,
			) as LogLevel) ?? "info"

		return new Scribe(this._transports, currentLevel, nextContext, nextPrefix, false, {
			sync: this._syncScope,
			async: this._asyncScope,
		})
	}

	setLevel(level: LogLevel): void {
		this._minWeight = LEVEL_WEIGHT[level]
	}

	/** Create a fast-path structured event logger backed by a `@synergy-js/codec` schema. */
	withCodec<T>(eventName: string, codec: Codec<T, any>): TypedLogger<T> {
		const emitTyped = (weight: number, level: ActiveLogLevel, data: T) => {
			if (weight < this._minWeight) return
			this._emit(weight, level, eventName, undefined, undefined, undefined, undefined, codec.toJSON(data))
		}

		return {
			trace: (d) => emitTyped(10, "trace", d),
			debug: (d) => emitTyped(20, "debug", d),
			info: (d) => emitTyped(30, "info", d),
			success: (d) => emitTyped(35, "success", d),
			warn: (d) => emitTyped(40, "warn", d),
			error: (d) => emitTyped(50, "error", d),
			fatal: (d) => emitTyped(60, "fatal", d),
		}
	}

	/** Render a Verdict `AppError` or `Err<AppError>` directly with Rust-style diagnostics. */
	diagnostic(error: AppError | Err<AppError>): void {
		if (50 < this._minWeight) return
		const appErr = error instanceof Err ? error.error : error
		this._emit(50, "error", appErr.message, undefined, [appErr])
	}

	trace(msg: string, ...args: unknown[]): void
	trace(meta: LogMeta, msg?: string): void
	trace(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(10, "trace", a, rest) }

	debug(msg: string, ...args: unknown[]): void
	debug(meta: LogMeta, msg?: string): void
	debug(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(20, "debug", a, rest) }

	info(msg: string, ...args: unknown[]): void
	info(meta: LogMeta, msg?: string): void
	info(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(30, "info", a, rest) }

	success(msg: string, ...args: unknown[]): void
	success(meta: LogMeta, msg?: string): void
	success(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(35, "success", a, rest) }

	warn(msg: string, ...args: unknown[]): void
	warn(meta: LogMeta, msg?: string): void
	warn(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(40, "warn", a, rest) }

	error(msg: string, ...args: unknown[]): void
	error(meta: LogMeta, msg?: string): void
	error(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(50, "error", a, rest) }

	fatal(msg: string, ...args: unknown[]): void
	fatal(meta: LogMeta, msg?: string): void
	fatal(a: string | LogMeta, ...rest: unknown[]): void { this._dispatch(60, "fatal", a, rest) }

	badge(label: string, msg: string, ...args: unknown[]): void {
		if (30 < this._minWeight) return
		this._emit(30, "info", msg, undefined, args.length ? args : undefined, undefined, label)
	}

	time(label: string, level: ActiveLogLevel = "info"): (finalMsg?: string) => number {
		const start = performance.now()
		const weight = LEVEL_WEIGHT[level]
		return (finalMsg?: string) => {
			const durationMs = Math.round((performance.now() - start) * 100) / 100
			if (weight >= this._minWeight) {
				this._emit(weight, level, finalMsg ?? label, undefined, undefined, durationMs)
			}
			return durationMs
		}
	}

	private _dispatch(
		weight: number,
		level: ActiveLogLevel,
		msgOrMeta: string | LogMeta,
		rest: unknown[],
	): void {
		if (weight < this._minWeight) return

		if (typeof msgOrMeta === "string") {
			this._emit(weight, level, msgOrMeta, undefined, rest.length ? rest : undefined)
		} else if (isAppError(msgOrMeta) || (msgOrMeta instanceof Err && isAppError(msgOrMeta.error))) {
			const appErr = msgOrMeta instanceof Err ? msgOrMeta.error : msgOrMeta
			const msg = typeof rest[0] === "string" ? rest[0] : appErr.message
			this._emit(weight, level, msg, undefined, [appErr])
		} else {
			const msg = typeof rest[0] === "string" ? rest[0] : ""
			const extra = rest.length > 1 ? rest.slice(1) : undefined
			this._emit(weight, level, msg, msgOrMeta, extra)
		}
	}

	private _emit(
		weight: number,
		level: ActiveLogLevel,
		msg: string,
		meta?: LogMeta,
		args?: unknown[],
		durationMs?: number,
		badge?: string,
		rawMetaJson?: string,
	): void {
		if (this._transports.length === 0) return

		const now = Date.now()
		const record: LogRecord = {
			time: now,
			timestamp: nowIso(now),
			level,
			weight,
			msg,
			context: this._context,
			badge,
			prefixJson: this._prefixJson,
			rawMetaJson,
			meta,
			args,
			durationMs,
		}

		for (let i = 0; i < this._transports.length; i++) {
			this._transports[i]!(record)
		}
	}

	/** Flush buffered records across all transports without closing streams. */
	flushSync(): void {
		for (let i = 0; i < this._transports.length; i++) {
			this._transports[i]!.flush?.()
		}
	}

	/** Asynchronously flush all transports without closing streams. */
	async flush(): Promise<void> {
		for (let i = 0; i < this._transports.length; i++) {
			await this._transports[i]!.flush?.()
		}
	}

	/** Synchronously dispose file transports and exit hooks via Sentinel's `SyncScope`. */
	[Symbol.dispose](): void {
		this._syncScope[Symbol.dispose]()
	}

	/** Asynchronously dispose remote & file transports via Sentinel's `Scope` + `SyncScope`. */
	async [Symbol.asyncDispose](): Promise<void> {
		await this._asyncScope[Symbol.asyncDispose]()
		this._syncScope[Symbol.dispose]()
	}
}
