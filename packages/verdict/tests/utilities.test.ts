import {describe, expect, test} from "bun:test"
import {err, fromNullable, isAppError, ok, result} from "../src"

describe("Utility functions (result.all, fromNullable, isAppError)", () => {
	test("result.all combines heterogeneous tuples and short-circuits on Err", () => {
		const success = result.all([ok("session" as const), ok(200), ok(true)] as const)
		expect(success.unwrap()).toEqual(["session", 200, true])

		const failure = result.all([ok("a"), err("FIRST_ERR"), err("SECOND_ERR")])
		expect(failure.isErr()).toBe(true)
		if (failure.isErr()) {
			expect(failure.error).toBe("FIRST_ERR")
		}
	})

	test("fromNullable converts null/undefined to Err and values to Ok", () => {
		expect(fromNullable("present", () => "NULL_ERR").unwrap()).toBe("present")
		expect(fromNullable(null, () => "NULL_ERR").isErr()).toBe(true)
		expect(fromNullable(undefined, () => "UNDEF_ERR").isErr()).toBe(true)
	})


	test("isAppError validates shape strictly", () => {
		expect(isAppError({code: "ERR", message: "msg"})).toBe(true)
		expect(isAppError({code: 123, message: "msg"})).toBe(false)
		expect(isAppError(new Error("standard error"))).toBe(false)
		expect(isAppError(null)).toBe(false)
	})
})