import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Server } from "bun"
import { s } from "@synergy-js/codec"
import { captureOrigin, err } from "@synergy-js/verdict"
import {
	Scribe,
	colors,
	fileTransport,
	remoteTransport,
	type LogRecord,
	type LogTransport, formatError,
} from "../src/index.ts"

let server: Server<unknown>
const receivedBatches: Array<{ logs: LogRecord[] }> = []

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url)
			if (req.method === "POST" && url.pathname === "/logs") {
				const payload = (await req.json()) as { logs: LogRecord[] }
				receivedBatches.push(payload)
				return new Response("OK", { status: 200 })
			}
			return new Response("Not Found", { status: 404 })
		},
	})
})

afterAll(async () => {
	await server.stop(true)
})

describe("@synergy-js/scribe", () => {
	test("sends batched logs to remote server and flushes deterministically via `await using`", async () => {
		const targetUrl = `http://localhost:${server.port}/logs`

		{
				await using log = new Scribe([remoteTransport(targetUrl, 10)], "info", "Sandbox")

			log.info("Event #1: Initializing network routine context map.")
			log.info("Event #2: Cache invalidation lookup executing.")
			log.info("Event #3: High-scale transaction threshold breached!")
		} // `await using` automatically drains remaining queue via Sentinel's `Scope`

		expect(receivedBatches.length).toBe(1)
		expect(receivedBatches[0]!.logs.length).toBe(3)
		expect(receivedBatches[0]!.logs[0]!.context).toBe("Sandbox")
		expect(receivedBatches[0]!.logs[0]!.msg).toBe(
			"Event #1: Initializing network routine context map.",
		)
	})

	test("creates child loggers with both string namespaces and pre-serialized JSON bindings", () => {
		const captured: LogRecord[] = []
		const mockTransport: LogTransport = (record) => {
			captured.push(record)
		}

		const root = new Scribe([mockTransport], "info", "info-logger")
		root.info(colors.blue("From Info Logger"))

		const childNamespace = root.child("info-logger-a")
		childNamespace.info("From info-logger-a")

		const childBound = childNamespace.child({ reqId: "req-99", region: "us-west" })
		childBound.warn("Slow query")

		expect(captured.length).toBe(3)

		expect(captured[1]!.context).toBe("info-logger::info-logger-a")
		expect(captured[1]!.msg).toBe("From info-logger-a")
		expect(captured[1]!.level).toBe("info")

		expect(captured[2]!.context).toBe("info-logger::info-logger-a")
		expect(captured[2]!.prefixJson).toBe('"reqId":"req-99","region":"us-west"')
	})

	test("renders Verdict AppError and Err as colored Rust diagnostics without stack dumps", () => {
		const failure = err({
			code: "DB_CONN_LOST",
			message: "Primary replica connection dropped",
			origin: captureOrigin(),
			context: { host: "db-01.internal", attempt: 3 },
			note: "TLS handshake timed out after 5000ms",
			help: "check security group egress rules on port 5432",
			cause: new Error("ECONNRESET"),
		})

		const output = Bun.stripANSI(formatError(failure))

		expect(output).toContain("error[DB_CONN_LOST]")
		expect(output).toContain("Primary replica connection dropped")
		expect(output).toContain("--> ")
		expect(output).toContain("= caused by:")
		expect(output).toContain("0: ECONNRESET")
		expect(output).toContain("= note: host=db-01.internal, attempt=3")
		expect(output).toContain("= note: TLS handshake timed out after 5000ms")
		expect(output).toContain("= help: check security group egress rules on port 5432")
		expect(output).not.toContain("at Object.")
	})

	test("logs structured events via `@synergy-js/codec` with `withCodec()`", () => {
		const captured: LogRecord[] = []
		const log = new Scribe([(r) => captured.push(r)], "info", "gateway")

		const HttpEvent = s.object({
			method: s.string(),
			path: s.string(),
			status: s.number({ int: true }),
		})

		const http = log.withCodec("http_request", HttpEvent)
		http.info({ method: "POST", path: "/v1/charges", status: 201 })

		expect(captured.length).toBe(1)
		expect(captured[0]!.msg).toBe("http_request")
		expect(captured[0]!.rawMetaJson).toBe('{"method":"POST","path":"/v1/charges","status":201}')
	})

	test("writes pre-spliced NDJSON to disk and closes stream cleanly via `using`", async () => {
		const dir = mkdtempSync(join(tmpdir(), "scribe-test-"))
		const logFile = join(dir, "app.ndjson")

		try {
			{
				using log = new Scribe([fileTransport(logFile)], "debug", "worker")
				const jobLog = log.child({ jobId: 42 })
				jobLog.info("Job started")
				jobLog.success("Job finished")
			} // `using` synchronously flushes & closes `WriteStream` via Sentinel's `SyncScope`

			// Wait one tick for OS file stream `end()` callback to finalize
			await Bun.sleep(20)

			const lines = readFileSync(logFile, "utf8").trim().split("\n")
			expect(lines.length).toBe(2)

			const first = JSON.parse(lines[0]!)
			expect(first.level).toBe("info")
			expect(first.context).toBe("worker")
			expect(first.jobId).toBe(42)
			expect(first.msg).toBe("Job started")
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
