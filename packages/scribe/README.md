# @synergy-js/scribe

Scribe is a structured logger with hierarchical contexts, configurable
transports, typed event logging, and formatted Verdict diagnostics. It runs on
Node.js and Bun.

## Install

```sh
pnpm add @synergy-js/scribe
# or: bun add @synergy-js/scribe
# or: npm install @synergy-js/scribe
```

## Create a logger

`Scribe.create()` configures the default console and optional file transports.
Pretty console output defaults to whether stdout is a TTY; the default level is
`info`.

```ts
import { Scribe } from "@synergy-js/scribe"

const log = Scribe.create({
	context: "api",
	level: "debug",
	file: "./logs/api.ndjson",
})

const users = log.child("users").child({ region: "west", component: "users" })
users.info("request received", { requestId: "req-42" })
users.error("database unavailable", new Error("connection refused"))
```

`child("name")` appends a namespace with `::`; `child(bindings)` adds structured
fields to all records from that child. You can combine them with
`child("name", bindings)`. Child loggers share their parent's transports and
lifecycle.

For manual transport setup, the constructor accepts
`new Scribe(transports, level?, context?)`. With no arguments it uses the
console transport at `info` level. A logger with an empty transport list is a
no-op.

## Levels and log calls

The levels, from least to most severe, are `trace`, `debug`, `info`, `success`,
`warn`, `error`, and `fatal`. Set the minimum level with `level` in
`Scribe.create()` or later with `setLevel(level)`. The special level `silent`
disables all log calls.

Each level accepts either a message and optional arguments, or structured
metadata followed by an optional message:

```ts
log.info("listening", { port: 3000 })
log.info({ port: 3000 }, "listening")
log.success("server ready")
log.badge("HTTP", "request complete", { status: 200 })
```

`time(label, level?)` starts a timer and returns a function that logs the
elapsed time (in milliseconds) and returns that duration when called.
`flushSync()` and `flush()` ask configured transports to flush buffered output.

## Transports

| Export | Behavior |
| --- | --- |
| `consoleTransport(options?)` | Formatted, colored stdout/stderr output. Supports `timestamps`, `contextStyle: "bracket" \| "pill"`, and `showOrigin`. |
| `fileTransport(path)` | Appends newline-delimited JSON records to a file, creating parent directories. The returned transport can be disposed. |
| `remoteTransport(url, maxBatchSize?)` | Posts batches as `{ logs: [...] }`; defaults to batches of 20, flushes on errors and before process exit, and supports async disposal. |

Pass transports through the `transports` option to `Scribe.create()`, or
directly to the constructor. Scribe does not include per-transport level
filtering; implement it in a custom transport when needed.

```ts
import {
	Scribe,
	consoleTransport,
	fileTransport,
} from "@synergy-js/scribe"

const log = Scribe.create({
	context: "worker",
	transports: [
		consoleTransport({ timestamps: true }),
		fileTransport("./logs/worker.ndjson"),
	],
})
```

When `transports` is supplied, `pretty` and `file` are not used to create
additional transports. File and remote transports use Node.js APIs and are
intended for server-side runtimes.

Use explicit resource management to flush and close transport resources:

```ts
{
	using log = Scribe.create({ file: "./logs/app.ndjson" })
	log.info("work complete")
} // disposes synchronously

{
	await using log = Scribe.create({
		transports: [remoteTransport("https://logs.example.test/ingest")],
	})
	log.info("remote event")
} // awaits asynchronous transport disposal
```

`Scribe` also exposes `Symbol.dispose` and `Symbol.asyncDispose`. `autoFlushOnExit`
defaults to `true` for `Scribe.create()` and installs a process-exit hook for
synchronous cleanup; set it to `false` to disable that hook.

## Typed structured logs

`withCodec(eventName, codec)` creates a level-specific logger that serializes
typed records with `@synergy-js/codec`:

```ts
import { s } from "@synergy-js/codec"
import { Scribe } from "@synergy-js/scribe"

const log = Scribe.create({ context: "gateway" })
const HttpRequest = s.object({
	method: s.string(),
	path: s.string(),
	status: s.number({ int: true }),
})

const http = log.withCodec("http_request", HttpRequest)
http.info({ method: "POST", path: "/v1/charges", status: 201 })
```

The codec validates/serializes the value to JSON, stored as the record's
structured metadata. The typed logger supports all active levels, including
`success` and `fatal`.

## Verdict diagnostics

`formatError()` renders a Verdict `AppError` or `Err<AppError>` as a colored,
Rust-style diagnostic string. `log.diagnostic(error)` sends one directly to
the logger's error transport, including useful origin, cause, context, note,
and help details when available.

```ts
import { err } from "@synergy-js/verdict"
import { formatError, Scribe } from "@synergy-js/scribe"

const failure = err({
	code: "DB_UNAVAILABLE",
	message: "Could not connect to the database",
	note: "Connection timed out after 5 seconds",
	help: "Check database connectivity and credentials",
})

console.log(formatError(failure, { showOrigin: false }))
Scribe.create({ context: "api" }).diagnostic(failure)
```

`formatError(input, { showOrigin? })` also accepts an `Err<AppError>`.
`isDiagnosticError(value)` identifies either supported error form.

## Colors and live output

`colors` exposes chainable ANSI formatters. These formatters return plain text
when no styles are chained.

```ts
import { colors } from "@synergy-js/scribe"

console.log(colors.bold.green("ready"))
console.log(colors.bold.bgBlue.black("starting"))
```

Available styles are `bold`, `dim`, `italic`, `underline`, foreground
`black`/`red`/`green`/`yellow`/`blue`/`magenta`/`cyan`/`gray`, and backgrounds
`bgBlack`/`bgRed`/`bgGreen`/`bgYellow`/`bgBlue`/`bgMagenta`/`bgCyan`.

## Custom transports and types

A `LogTransport` receives each `LogRecord` synchronously. It may also provide
an optional `flush()` method and `Symbol.dispose` / `Symbol.asyncDispose`
methods for lifecycle management.

```ts
import { Scribe, type LogTransport } from "@synergy-js/scribe"

const transport: LogTransport = (record) => {
	process.stdout.write(`${record.timestamp} ${record.level}: ${record.msg}\n`)
}

const log = new Scribe([transport], "info", "custom")
log.info("hello")
```

`LogRecord` includes `time`, ISO `timestamp`, `level`, numeric `weight`, `msg`,
and optional `context`, `badge`, structured `meta`, `args`, and `durationMs`.
`LogLevel` also includes `silent`; `ActiveLogLevel` excludes it. The package
root exports the logger, transports, diagnostic helpers, color helpers, and
their public types.
