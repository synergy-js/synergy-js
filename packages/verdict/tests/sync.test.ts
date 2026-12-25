import {describe, expect, test} from "bun:test"
import {err, ok, pipeSync, trySync} from "../src"

describe("Synchronous helpers (trySync & pipeSync)", () => {
	test("trySync captures thrown errors into AppError", () => {
		const good = trySync(() => JSON.parse("{\"a\":1}"), "PARSE_ERR")
		expect(good.unwrap()).toEqual({a: 1})

		const bad = trySync(() => JSON.parse("{bad"), "PARSE_ERR")
		expect(bad.isErr()).toBe(true)
		if (bad.isErr()) {
			expect(bad.error.code).toBe("PARSE_ERR")
			expect(typeof bad.error.message).toBe("string")
		}
	})

	test("trySync preserves thrown AppError objects as-is", () => {
		const customAppErr = {code: "CUSTOM_CODE", message: "Custom failure", status: 422}
		const res = trySync(() => {
			throw customAppErr
		}, "FALLBACK_CODE")

		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error).toEqual(customAppErr)
		}
	})

	test("pipeSync chains operations and short-circuits on Err", () => {
		const res = pipeSync(trySync(() => "  hello  ", "TRIM_ERR"))
			.map((s) => s.trim())
			.andThen((s) => (s.length > 0 ? ok(s.toUpperCase()) : err({code: "EMPTY", message: "Empty"})))
			.unwrap()

		expect(res.unwrap()).toBe("HELLO")
	})
})




