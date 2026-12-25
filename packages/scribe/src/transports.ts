import { createWriteStream, mkdirSync, type WriteStream } from "node:fs"
import { dirname } from "node:path"
import { inspect } from "node:util"
import { colors } from "./colors.ts"
import {
	type ConsoleTransportOptions,
	type LogPayload,
	type LogTransport,
} from "./types.ts"

const levelColor: Record<LogPayload["level"], (text: string) => string> = {
	trace: colors.magenta,
	debug: colors.cyan,
	info: colors.blue,
	success: colors.bold.green,
	warn: colors.bold.yellow,
	error: colors.bold.red,
}

const levelPillColor: Record<LogPayload["level"], (text: string) => string> = {
	trace: colors.bold.bgMagenta.black,
	debug: colors.bold.bgCyan.black,
	info: colors.bold.bgBlue.black,
	success: colors.bold.bgGreen.black,
	warn: colors.bold.bgYellow.black,
	error: colors.bold.bgRed.black,
}

const levelLabels: Record<LogPayload["level"], string> = {
	trace: "TRACE  ",
	debug: "DEBUG  ",
	info: "INFO   ",
	success: "SUCCESS",
	warn: "WARN   ",
	error: "ERROR  ",
}

// Uses Node/Bun's native C++ stream buffer instead of manual JS string concatenation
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

export const consoleTransport = (
	options: ConsoleTransportOptions = {}
): LogTransport => {

	const showTimestamps = options.timestamps ?? false
	const contextStyle = options.contextStyle ?? "bracket"
	const out = createCorkedWriter(process.stdout)
	const err = createCorkedWriter(process.stderr)

	return (payload) => {
		const isErr = payload.level === "error" || payload.level === "warn"
		const writer = isErr ? err : out
		const colorize = levelColor[payload.level]

		const time = showTimestamps ? `${colors.dim(payload.timestamp)} ` : ""
		const level = `${colorize(levelLabels[payload.level])} `

		const ctx = payload.context
			? contextStyle === "pill"
				? `${levelPillColor[payload.level](` ${payload.context} `)} `
				: `${colorize(`[${payload.context}]`)} `
			: ""
		const duration = payload.durationMs !== undefined
			? ` ${colorize(`(+${payload.durationMs}ms)`)}`
			: ""

		writer.write(`${time}${level}${ctx}${payload.message}${duration}\n`, payload.level === "error")

		if (!payload.args) return

		for (let i = 0; i < payload.args.length; i++) {
			const arg = payload.args[i]
			const formatted = typeof arg === "object" && arg !== null
				? inspect(arg, { colors: true, depth: 4 })
				: `  ${colors.dim("└─")} ${String(arg)}`

			writer.write(`${formatted}\n`)
		}
	}
}

export const fileTransport = (outputPath: string): LogTransport => {
	mkdirSync(dirname(outputPath), { recursive: true })
	const stream = createWriteStream(outputPath, { flags: "a" })
	const writer = createCorkedWriter(stream)

	process.once("exit", () => {
		writer.flush()
		stream.end()
	})

	return (payload) => {
		const record = JSON.stringify({
			level: payload.level,
			timestamp: payload.timestamp,
			...(payload.context && { context: payload.context }),
			message: payload.message,
			...(payload.durationMs !== undefined && { durationMs: payload.durationMs }),
			...(payload.args && { args: payload.args }),
		})

		writer.write(`${record}\n`, payload.level === "error")
	}
}

export const remoteTransport = (
	endpointUrl: string,
	maxBatchSize = 20): LogTransport => {
	let queue: LogPayload[] = []

	const flush = async (isExiting = false) => {
		if (queue.length === 0) return
		const batch = queue
		queue = []

		try {
			await fetch(endpointUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ logs: batch }),
				signal: isExiting ? AbortSignal.timeout(500) : undefined,
			})
		} catch {
			// Fail silently so unreachable telemetry never crashes the app
		}
	}

	process.once("beforeExit", async () => {
		if (queue.length > 0) await flush(true)
	})

	return (payload) => {
		queue.push(payload)
		if (queue.length >= maxBatchSize || payload.level === "error") {
			void flush()
		}
	}
}
