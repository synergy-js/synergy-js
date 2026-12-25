import {describe, expect, test} from "bun:test"
import {err, ok} from "../src"

describe("Ok and Err primitives", () => {
	test("Ok methods transform, filter, and unwrap values", () => {
		const val = ok(10)
			.map((n) => n * 2)
			.andThen((n) => (n > 15 ? ok(n + 5) : err("too small")))
			.filter(
				(n) => n === 25,
				() => "wrong number",
			)

		expect(val.isOk()).toBe(true)
		expect(val.isErr()).toBe(false)
		expect(val.unwrap()).toBe(25)
		expect(val.unwrapOr(0)).toBe(25)
		expect(val.toNullable()).toBe(25)
		expect(val.toTuple()).toEqual([null, 25])
	})

	test("Err methods short-circuit and recover via orElse", () => {
		let mapCalled = false
		const failure = err("INITIAL_ERR")
			.map(() => {
				mapCalled = true
				return "never"
			})
			.mapErr((e) => `${e}_MAPPED`)

		expect(mapCalled).toBe(false)
		expect(failure.isErr()).toBe(true)
		expect(failure.unwrapOr("fallback")).toBe("fallback")
		expect(failure.toNullable()).toBeNull()
		expect(failure.toTuple()).toEqual(["INITIAL_ERR_MAPPED", null])

		const recovered = failure.orElse((e) => ok(`recovered from ${e}`))
		expect(recovered.unwrap()).toBe("recovered from INITIAL_ERR_MAPPED")
	})

	test("match() exhaustively handles Ok and Err", () => {
		const okMsg = ok(42).match({
			Ok: (n) => `value:${n}`,
			Err: () => "err",
		})
		const errMsg = err("boom").match({
			Ok: () => "ok",
			Err: (e) => `err:${e}`,
		})

		expect(okMsg).toBe("value:42")
		expect(errMsg).toBe("err:boom")
	})
})