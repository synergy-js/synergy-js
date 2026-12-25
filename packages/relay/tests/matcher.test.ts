import { describe, expect, it } from "@rstest/core"
import { createEventId, patternToRegex } from "../src/engine/matcher.ts"

describe("patternToRegex", () => {
	it("matches exact event names", () => {
		const re = patternToRegex("order:created")
		expect(re.test("order:created")).toBe(true)
		expect(re.test("order:shipped")).toBe(false)
		expect(re.test("xorder:created")).toBe(false)
	})

	it("matches '*' and '**' against any non-empty event name", () => {
		expect(patternToRegex("*").test("anything:goes")).toBe(true)
		expect(patternToRegex("**").test("anything:goes")).toBe(true)
		expect(patternToRegex("*").test("")).toBe(false)
	})

	it("treats single '*' as one colon-delimited segment", () => {
		const re = patternToRegex("order:*")
		expect(re.test("order:created")).toBe(true)
		expect(re.test("order:nested:created")).toBe(false)
		expect(re.test("payment:created")).toBe(false)
	})

	it("treats '**' as a multi-segment wildcard", () => {
		const re = patternToRegex("order:**")
		expect(re.test("order:created")).toBe(true)
		expect(re.test("order:nested:created")).toBe(true)
		expect(re.test("payment:created")).toBe(false)
	})

	it("escapes regex metacharacters in literal patterns", () => {
		const re = patternToRegex("a.b+c(d)")
		expect(re.test("a.b+c(d)")).toBe(true)
		expect(re.test("axb+c(d)")).toBe(false)
		expect(re.test("a.bccd")).toBe(false)
	})

	it("caches regex instances per pattern", () => {
		expect(patternToRegex("cache:check")).toBe(patternToRegex("cache:check"))
	})
})

describe("createEventId", () => {
	it("returns a non-empty unique string", () => {
		const a = createEventId()
		const b = createEventId()
		expect(a).toBeTypeOf("string")
		expect(a.length).toBeGreaterThan(0)
		expect(a).not.toBe(b)
	})
})
