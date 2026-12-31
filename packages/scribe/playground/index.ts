import { captureOrigin, err } from "@synergy-js/verdict"
import { scope } from "@synergy-js/sentinel"
import { s } from "@synergy-js/codec"
import { Scribe } from "../src/index.ts"

const HttpEvent = s.object({
	method: s.string(),
	path: s.string(),
	status: s.number({ int: true }),
})

await scope(async (_defer, ctx) => {
	const log = ctx.own(Scribe.create({ context: "playground", level: "trace" }))
	const http = log.withCodec("http_request", HttpEvent)

	log.info("Starting Scribe + Verdict + Codec + Sentinel playground")
	http.info({ method: "GET", path: "/api/health", status: 200 })

	const res = err({
		code: "CONFIG_MISSING",
		message: "Required upstream API token is missing",
		origin: captureOrigin(),
		context: { envVar: "UPSTREAM_TOKEN", region: "us-west" },
		note: "fallback anonymous mode is disabled in production",
		help: "export UPSTREAM_TOKEN in your .env file and restart",
		cause: new Error("ENOENT: .env not found"),
	})

	// Handle the Err cleanly with Scribe's Rust diagnostic renderer (zero stack dump)
	res.inspectErr((e) => {
		log.diagnostic(e)
		process.exitCode = 1
	})
})