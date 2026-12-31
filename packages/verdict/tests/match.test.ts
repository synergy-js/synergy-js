import { describe, expect, it } from "bun:test"
import { err, match, matchBy, ok, variant, type Result } from "../src"

type JobState =
	| ReturnType<typeof variant<"Queued", { position: number }>>
	| ReturnType<typeof variant<"Running", { progress: number }>>
	| ReturnType<typeof variant<"Done", { output: string }>>
	| ReturnType<typeof variant<"Failed", { reason: string }>>

describe("Match functionality", () => {
	it("matches Result<T, E> values via top-level match()", () => {
		const success: Result<number, string> = ok(42)
		const failure: Result<number, string> = err("boom")

		expect(
			match(success, {
				Ok: (v) => `value:${v}`,
				Err: (e) => `err:${e}`,
			}),
		).toBe("value:42")

		expect(
			match(failure, {
				Ok: (v) => `value:${v}`,
				Err: (e) => `err:${e}`,
			}),
		).toBe("err:boom")
	})

	it("matches discriminated unions exhaustively using `tag`", () => {
		const state: JobState = variant("Running", { progress: 80 })

		const label = match(state, {
			Queued: ({ position }: Extract<JobState, {tag: "Queued"}>) => `Queue #${position}`,
			Running: ({ progress }: Extract<JobState, {tag: "Running"}>) => `Running ${progress}%`,
			Done: ({ output }: Extract<JobState, {tag: "Done"}>) => `Done: ${output}`,
			Failed: ({ reason }: Extract<JobState, {tag: "Failed"}>) => `Failed: ${reason}`,
		})

		expect(label).toBe("Running 80%")
	})

	it("supports alternative standard discriminants (`type`, `kind`, `code`, `_tag`)", () => {
		type AppEvent =
			| { type: "click"; x: number; y: number }
			| { type: "keypress"; key: string }

		const ev: AppEvent = { type: "keypress", key: "Enter" }

		const handle = (ev: AppEvent) =>
			match(ev, {
				click: ({ x, y }: Extract<AppEvent, {type: "click"}>) => `${x},${y}`,
				keypress: ({ key }: Extract<AppEvent, {type: "keypress"}>) => `key:${key}`,
			})

		expect(handle({ type: "keypress", key: "Enter" })).toBe("key:Enter")
	})

	it("supports wildcard `_` fallback arms for partial matching", () => {
		const queued: JobState = variant("Queued", { position: 3 })
		const done: JobState = variant("Done", { output: "ok" })

		const isTerminal = (s: JobState) =>
			match(s, {
				Done: () => true,
				Failed: () => true,
				_: () => false,
			})

		expect(isTerminal(queued)).toBe(false)
		expect(isTerminal(done)).toBe(true)
	})

	it("matches custom discriminant keys via matchBy()", () => {
		type HttpResponse =
			| { status: 200; body: string }
			| { status: 404; missing: string }

		const res: HttpResponse = { status: 404, missing: "/api/users" }

		const summary = matchBy(res, "status", {
			200: ({ body }: Extract<HttpResponse, {status: 200}>) => body,
			404: ({ missing }: Extract<HttpResponse, {status: 404}>) => `Not found: ${missing}`,
		})

		expect(summary).toBe("Not found: /api/users")
	})

	it("throws descriptive errors on missing discriminants or unhandled runtime variants", () => {
		expect(() => match({ foo: "bar" } as any, { _: () => null } as any)).toThrow(
			"discriminant key",
		)

		expect(() =>
			matchBy({ status: 500 } as any, "status", {
				200: () => "ok",
			} as any),
		).toThrow('unhandled variant "500"')
	})
})
