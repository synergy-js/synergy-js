import { createWriteStream, mkdirSync, type WriteStream } from "node:fs"
import { dirname } from "node:path"
import { inspect } from "node:util"
import { guard, syncGuard } from "@synergy-js/sentinel"
import { Err, trySync } from "@synergy-js/verdict"
import { colors } from "./colors.ts"
import { formatError, isDiagnosticError } from "./diagnostic.ts"
import {
	type AsyncDisposableLogTransport,
	type ConsoleTransportOptions,
	type DisposableLogTransport,
	type LogRecord,
	type LogTransport,
} from "./types.ts"

const levelColor: Record<LogRecord["level"], (text: string) => string> = {
	trace: colors.magenta,
	debug: colors.cyan,
	info: colors.blue,
	success: colors.bold.green,
	warn: colors.bold.yellow,
	error: colors.bold.red,
	fatal: colors.bold.bgRed.black,
}

const levelPillColor: Record<LogRecord["level"], (text: string) => string> = {
	trace: colors.bold.bgMagenta.black,
	debug: colors.bold.bgCyan.black,
	info: colors.bold.bgBlue.black,
	success: colors.bold.bgGreen.black,
	warn: colors.bold.bgYellow.black,
	error: colors.bold.bgRed.black,
	fatal: colors.bold.bgRed.black,
}

const levelLabels: Record<LogRecord["level"], string> = {
	trace: "TRACE  ",
	debug: "DEBUG  ",
	info: "INFO   ",
	success: "SUCCESS",
	warn: "WARN   ",
	error: "ERROR  ",
	fatal: "FATAL  ",
}

const createCorkedWriter = (stream: NodeJS.WriteStream | WriteStream) => {
	let corked = false

	const uncork = () => {
		if (corked) {
			corked = false
			stream.uncork()
		}
	}

	return {
		write(chunk: string, immediate = false) {
			if (!corked) {
				stream.cork()
				corked = true
				queueMicrotask(uncork)
			}
			stream.write(chunk)
			if (immediate) uncork()
		},
		flush: uncork,
	}
}

const serializeNdjsonLine = (r: LogRecord): string => {
	let line = `{"time":${r.time},"level":${JSON.stringify(r.level)},"msg":${JSON.stringify(r.msg)}`
	if (r.context) line += `,"context":${JSON.stringify(r.context)}`
	if (r.badge) line += `,"badge":${JSON.stringify(r.badge)}`
	if (r.prefixJson) line += `,${r.prefixJson}`
	if (r.durationMs !== undefined) line += `,"durationMs":${r.durationMs}`
	if (r.rawMetaJson) line += `,"meta":${r.rawMetaJson}`
	else if (r.meta) line += `,"meta":${JSON.stringify(r.meta)}`
	if (r.args) line += `,"args":${JSON.stringify(r.args)}`
	return `${line}}\n`
}

export const consoleTransport = (
	options: ConsoleTransportOptions = {},
): LogTransport => {
	const showTimestamps = options.timestamps ?? false
	const contextStyle = options.contextStyle ?? "bracket"
	const showOrigin = options.showOrigin ?? true
	const out = createCorkedWriter(process.stdout)
	const err = createCorkedWriter(process.stderr)

	return (record) => {
		const isErr = record.weight >= 40
		const writer = isErr ? err : out
		const colorize = levelColor[record.level]

		const time = showTimestamps ? `${colors.dim(record.timestamp)} ` : ""
		const level = `${colorize(levelLabels[record.level])} `
		const ctx = record.context
			? contextStyle === "pill"
				? `${levelPillColor[record.level](` ${record.context} `)} `
				: `${colorize(`[${record.context}]`)} `
			: ""
		const badge = record.badge ? `${colors.bold.bgCyan.black(` ${record.badge} `)} ` : ""
		const duration = record.durationMs !== undefined ? ` ${colorize(`(+${record.durationMs}ms)`)}` : ""

		const singleArg = record.args?.length === 1 ? record.args[0] : undefined
		if (singleArg && isDiagnosticError(singleArg)) {
			const appErr = singleArg instanceof Err ? singleArg.error : singleArg
			if (appErr.message === record.msg) {
				writer.write(
					`${time}${level}${ctx}${badge}${duration ? `${duration.trim()}\n` : "\n"}${formatError(appErr, { showOrigin })}\n`,
					true,
				)
				return
			}
		}

		writer.write(`${time}${level}${ctx}${badge}${record.msg}${duration}\n`, isErr)

		if (record.rawMetaJson) {
			const parsed = trySync(() => JSON.parse(record.rawMetaJson!)).unwrapOr(record.rawMetaJson)
			writer.write(`${inspect(parsed, { colors: true, depth: 4 })}\n`)
		} else if (record.meta) {
			writer.write(`${inspect(record.meta, { colors: true, depth: 4 })}\n`)
		}

		if (!record.args) return

		for (let i = 0; i < record.args.length; i++) {
			const arg = record.args[i]
			if (isDiagnosticError(arg)) {
				writer.write(`${formatError(arg, { showOrigin })}\n`, true)
				continue
			}

			const formatted =
				typeof arg === "object" && arg !== null
					? inspect(arg, { colors: true, depth: 4 })
					: `  ${colors.dim("└─")} ${String(arg)}`

			writer.write(`${formatted}\n`)
		}
	}
}

export const fileTransport = (outputPath: string): DisposableLogTransport => {
	mkdirSync(dirname(outputPath), { recursive: true })
	const stream = createWriteStream(outputPath, { flags: "a" })
	const writer = createCorkedWriter(stream)

	const handle = syncGuard({ stream, writer }, ({ stream, writer }) => {
		writer.flush()
		stream.end()
	})

	const onExit = () => {
		handle.drop()
	}
	process.once("exit", onExit)

	const transport = ((record: LogRecord) => {
		if (handle.isDropped) return
		handle.value.writer.write(serializeNdjsonLine(record), record.weight >= 40)
	}) as DisposableLogTransport

	transport.flush = () => {
		if (!handle.isDropped) handle.value.writer.flush()
	}

	transport[Symbol.dispose] = () => {
		process.off("exit", onExit)
		handle.drop()
	}

	return transport
}

export const remoteTransport = (
	endpointUrl: string,
	maxBatchSize = 20,
): AsyncDisposableLogTransport => {
	const state = { queue: [] as LogRecord[] }

	const drain = async (isExiting = false) => {
		if (state.queue.length === 0) return
		const batch = state.queue
		state.queue = []

		await trySync(async () => {
			await fetch(endpointUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ logs: batch }),
				signal: isExiting ? AbortSignal.timeout(500) : undefined,
			})
		}).unwrap()
	}

	const handle = guard(state, () => drain(true))

	const onBeforeExit = () => {
		void handle.drop()
	}
	process.once("beforeExit", onBeforeExit)

	const transport = ((record: LogRecord) => {
		if (handle.isDropped) return
		handle.value.queue.push(record)
		if (handle.value.queue.length >= maxBatchSize || record.weight >= 50) {
			void drain(false)
		}
	}) as AsyncDisposableLogTransport

	transport.flush = () => drain(false)

	transport[Symbol.asyncDispose] = async () => {
		process.off("beforeExit", onBeforeExit)
		await handle.drop()
	}

	return transport
}
