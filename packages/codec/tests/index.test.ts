import { describe, expect, it } from "bun:test"
import { compile, s, type Infer } from "../src/index.ts"

const UserPacketSchema = s.object({
	id: s.bigint(),
	username: s.rename("user_name", s.string({ trim: true, min: 3, max: 20, pattern: /^[a-z0-9_]+$/ })),
	email: s.string({ trim: true, lowercase: true, email: true }),
	role: s.default(s.enum(["user", "admin", "architect"] as const), "user"),
	score: s.number({ min: 0, max: 100 }),
	active: s.boolean(),
	createdAt: s.rename("created_at", s.date()),
	roles: s.set(s.string(), { nonempty: true }),
	tags: s.array(s.string(), { max: 5 }),
	avatar: s.bytes(),
	nickname: s.optional(s.string({ min: 2 })),
	retries: s.default(s.number({ int: true, nonnegative: true }), 3),
})

type UserPacket = Infer<typeof UserPacketSchema>

const UserPacketCodec = compile(UserPacketSchema)

const makeSample = (): UserPacket => ({
	id: 9007199254740993n,
	username: "mpayne",
	email: "mpayne@synergy.dev",
	role: "architect",
	score: 99.5,
	active: true,
	createdAt: new Date("2026-12-23T02:40:00.000Z"),
	roles: new Set(["admin", "architect"]),
	tags: ["synergy", "rust", "ts"],
	avatar: new Uint8Array([1, 2, 3, 254, 255]),
	retries: 3,
})

describe("@synergy-js/codec", () => {
	it("round-trips rich JS types through JSON with field renaming & defaults", () => {
		const sample = makeSample()
		const json = UserPacketCodec.toJSON(sample)
		const rawObj = JSON.parse(json) as Record<string, unknown>

		expect(rawObj.user_name).toBe("mpayne")
		expect(rawObj.created_at).toBe("2026-12-23T02:40:00.000Z")
		expect(rawObj.id).toBe("9007199254740993")
		expect(rawObj.roles).toEqual(["admin", "architect"])

		const res = UserPacketCodec.fromJSON(json)
		expect(res.isOk()).toBe(true)
		if (res.isOk()) {
			expect(res.value.id).toBe(9007199254740993n)
			expect(res.value.username).toBe("mpayne")
			expect(res.value.role).toBe("architect")
			expect(res.value.createdAt).toBeInstanceOf(Date)
			expect(res.value.roles).toBeInstanceOf(Set)
			expect(Array.from(res.value.avatar)).toEqual([1, 2, 3, 254, 255])
			expect(res.value.nickname).toBeUndefined()
		}
	})

	it("applies string transforms (trim, lowercase) and #[serde(default)] fallbacks", () => {
		const res = UserPacketCodec.safeParse({
			id: "42",
			user_name: "  alice_99  ",
			email: "  ALICE@Example.COM ",
			score: 85,
			active: true,
			created_at: "2026-01-01T00:00:00.000Z",
			roles: ["member"],
			tags: [],
			avatar: "",
		})

		expect(res.isOk()).toBe(true)

		if (res.isOk()) {
			expect(res.value.username).toBe("alice_99")
			expect(res.value.email).toBe("alice@example.com")
			expect(res.value.role).toBe("user")
			expect(res.value.retries).toBe(3)
		}
	})

	it("enforces string, number, enum, array rules, and custom s.refine() invariants", () => {
		const SignupSchema = s.refine(
			s.object({
				password: s.string({ min: 8 }),
				confirm: s.string({ min: 8 }),
				age: s.number({ coerce: true, int: true, min: 18 }),
				acceptTerms: s.boolean({ coerce: true }),
			}),
			(data) => data.password === data.confirm,
			"Passwords do not match",
		)

		const SignupCodec = compile(SignupSchema)

		// Coerces form strings and passes refinement
		const valid = SignupCodec.safeParse({
			password: "supersecret",
			confirm: "supersecret",
			age: "29",
			acceptTerms: "true",
		})
		expect(valid.isOk()).toBe(true)
		if (valid.isOk()) {
			expect(valid.value.age).toBe(29)
			expect(valid.value.acceptTerms).toBe(true)
		}

		// Fails refinement with custom message
		const mismatch = SignupCodec.safeParse({
			password: "supersecret",
			confirm: "different123",
			age: "29",
			acceptTerms: "true",
		})
		expect(mismatch.isErr()).toBe(true)
		if (mismatch.isErr()) {
			expect(mismatch.error.message).toContain("Passwords do not match")
		}

		// Fails email validation with exact nested path
		const badEmail = UserPacketCodec.safeParse({
			...UserPacketCodec.encode(makeSample()) as Record<string, unknown>,
			email: "not-an-email",
		})
		expect(badEmail.isErr()).toBe(true)
		if (badEmail.isErr()) {
			expect(badEmail.error.context?.path).toBe("email")
		}
	})

	it("implements Standard Schema v1 (~standard.validate)", () => {
		const PortCodec = compile(s.number({ coerce: true, int: true, min: 1, max: 65535 }))

		expect(PortCodec["~standard"].version).toBe(1)
		expect(PortCodec["~standard"].vendor).toBe("@synergy-js/codec")

		const okRes = PortCodec["~standard"].validate("8080")
		expect(okRes.issues).toBeUndefined()
		if (!okRes.issues) {
			expect(okRes.value).toBe(8080)
		}

		const errRes = PortCodec["~standard"].validate("99999")
		expect(errRes.issues?.length).toBe(1)
		expect(errRes.issues?.[0]?.message).toContain("<= 65535")
	})

	it("round-trips rich JS types through JIT-compiled binary format", () => {
		const sample = makeSample()
		const bytes = UserPacketCodec.toBinary(sample)

		expect(bytes).toBeInstanceOf(Uint8Array)
		expect(bytes.byteLength).toBeLessThan(UserPacketCodec.toJSON(sample).length)

		const res = UserPacketCodec.fromBinary(bytes)
		expect(res.isOk()).toBe(true)

		if (res.isOk()) {
			expect(res.value.id).toBe(9007199254740993n)
			expect(res.value.username).toBe("mpayne")
			expect(res.value.email).toBe("mpayne@synergy.dev")
			expect(res.value.role).toBe("architect")
			expect(res.value.score).toBe(99.5)
			expect(res.value.active).toBe(true)
			expect(res.value.createdAt.toISOString()).toBe("2026-12-23T02:40:00.000Z")
			expect(Array.from(res.value.roles)).toEqual(["admin", "architect"])
			expect(res.value.tags).toEqual(["synergy", "rust", "ts"])
			expect(Array.from(res.value.avatar)).toEqual([1, 2, 3, 254, 255])
			expect(res.value.retries).toBe(3)
		}
	})

	it("returns a Verdict Err on truncated binary payloads", () => {
		const bytes = UserPacketCodec.toBinary(makeSample())
		const truncated = bytes.slice(0, 10)

		const res = UserPacketCodec.fromBinary(truncated)
		expect(res.isErr()).toBe(true)
		if (res.isErr()) {
			expect(res.error.code).toBe("SERDE_BINARY_DECODE_ERROR")
		}
	})
})
