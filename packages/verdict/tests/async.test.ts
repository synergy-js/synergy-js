import {describe, expect, test} from "bun:test"
import {err, ok, pipeAsync, ResultAsync, tryAsync} from "../src"

describe("Asynchronous helpers (tryAsync, pipeAsync, ResultAsync)", () => {
	test("tryAsync resolves Ok and supports direct chaining", async () => {
		const chained = await tryAsync(async () => ({message: "IT WORKED!"}), "NET_ERR")
			.map((data) => data.message)
			.unwrapOr("fallback")

		expect(chained).toBe("IT WORKED!")
	})

	test("tryAsync retries transient failures and succeeds", async () => {
		let attempts = 0

		const res = await tryAsync(
			async () => {
				attempts++
				if (attempts < 3) {
					throw new Error("Temporary glitch")
				}
				return "recovered"
			},
			{attempts: 4, delayMs: 5},
			"RETRY_EXHAUSTED",
		)

		expect(attempts).toBe(3)
		expect(res.unwrap()).toBe("recovered")
	})

	test("tryAsync stops retrying when shouldRetry returns false", async () => {
		let attempts = 0

		const res = await tryAsync(
			async () => {
				attempts++
				throw new Error("Fatal 404")
			},
			{
				attempts: 5,
				delayMs: 5,
				shouldRetry: (e) => !(e instanceof Error && e.message.includes("404")),
			},
			"NOT_FOUND",
		)

		expect(attempts).toBe(1)
		expect(res.isErr()).toBe(true)
	})

	test("tryAsync aborts immediately when AbortSignal is triggered", async () => {
		const controller = new AbortController()
		controller.abort()

		const res = await tryAsync(
			async () => "should not run",
			{signal: controller.signal},
			"ERR",
		)

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("ABORTED")
		}
	})

	test("pipeAsync chains async steps and recovers with orElse", async () => {
		const out = await pipeAsync(tryAsync(async () => 5, "ERR"))
			.map(async (n) => n * 2)
			.andThen(async (n) => (n > 20 ? ok(n) : err({code: "TOO_LOW", message: "Low"})))
			.orElse(async (e) => ok(`fallback:${e.code}`))
			.unwrap()

		expect(out.unwrap()).toBe("fallback:TOO_LOW")
	})

	test("ResultAsync static constructors return the proper result", async () => {
		const fromSafe = await ResultAsync.fromSafePromise(Promise.resolve("safe")).unwrap()
		expect(fromSafe.unwrap()).toBe("safe")

		const fromRejected = await ResultAsync.fromPromise(
			Promise.reject(new Error("fail")),
			() => "MAPPED_ERR",
		).unwrap()

		expect(fromRejected.isErr()).toBe(true)
		if (fromRejected.isErr()) {
			expect(fromRejected.error).toBe("MAPPED_ERR")
		}
	})
})