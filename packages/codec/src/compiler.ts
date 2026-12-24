import { err, ok, type AppError, type Result } from "@synergy-js/verdict"
import { compileBinary } from "./binary.ts"
import type { CompiledCodec, Refinement, Schema } from "./types.ts"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const isValidUrl = (val: string): boolean => {
	try {
		new URL(val)
		return true
	} catch {
		return false
	}
}

const fail = (path: string, message: string): Result<never, AppError> =>
	err({
		code: "SERDE_DECODE_ERROR",
		message: `Invalid value at "${path || "root"}": ${message}`,
		context: {
			path,
			issues: [{ path: path ? path.split(".") : [], message }],
		},
	})

const b64Encode = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))

const b64Decode = (str: string): Uint8Array => {
	const bin = atob(str)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
}

export const compile = <T>(schema: Schema<T, any>): CompiledCodec<T> => {
	const defaults: Array<() => unknown> = []
	const patterns: RegExp[] = []
	const enumSets: Array<Set<string>> = []
	const refinements: Array<Refinement<any>> = []
	let varSeq = 0
	const nextVar = (prefix: string) => `${prefix}_${varSeq++}`

	const genEncode = (s: Schema<any, any>, srcExpr: string): string => {
		const n = s._node
		switch (n.kind) {
			case "string":
			case "enum":
			case "number":
			case "boolean":
			case "literal":
				return srcExpr
			case "bigint":
				return `${srcExpr}.toString()`
			case "date":
				return `${srcExpr}.toISOString()`
			case "bytes":
				return `b64Encode(${srcExpr})`
			case "array": {
				const itemVar = nextVar("item")
				return `${srcExpr}.map((${itemVar}) => (${genEncode(n.item, itemVar)}))`
			}
			case "set": {
				const itemVar = nextVar("item")
				return `Array.from(${srcExpr}, (${itemVar}) => (${genEncode(n.item, itemVar)}))`
			}
			case "object": {
				const entries = Object.entries(n.shape)
				const pairs = entries.map(([tsKey, child]) => {
					const wireKey = JSON.stringify(child._node.wireName ?? tsKey)
					const access = `${srcExpr}[${JSON.stringify(tsKey)}]`
					const encoded = genEncode(child, access)
					return child._node.optional
						? `...(${access} !== undefined ? { [${wireKey}]: ${encoded} } : {})`
						: `[${wireKey}]: ${encoded}`
				})
				return `({ ${pairs.join(", ")} })`
			}
		}
	}

	const genDecode = (
		s: Schema<any, any>,
		rawExpr: string,
		outExpr: string,
		pathExpr: string,
	): string => {
		const n = s._node
		let body = ""

		switch (n.kind) {
			case "string": {
				const strVar = nextVar("str")
				const r = n.rules
				const checks: string[] = []
				if (r?.trim) checks.push(`${strVar} = ${strVar}.trim();`)
				if (r?.lowercase) checks.push(`${strVar} = ${strVar}.toLowerCase();`)
				if (r?.uppercase) checks.push(`${strVar} = ${strVar}.toUpperCase();`)
				if (r?.min !== undefined) {
					const msg = JSON.stringify(r.message ?? `must be at least ${r.min} characters`)
					checks.push(`if (${strVar}.length < ${r.min}) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.max !== undefined) {
					const msg = JSON.stringify(r.message ?? `must be at most ${r.max} characters`)
					checks.push(`if (${strVar}.length > ${r.max}) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.email) {
					const msg = JSON.stringify(r.message ?? "must be a valid email address")
					checks.push(`if (!EMAIL_RE.test(${strVar})) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.url) {
					const msg = JSON.stringify(r.message ?? "must be a valid URL")
					checks.push(`if (!isValidUrl(${strVar})) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.uuid) {
					const msg = JSON.stringify(r.message ?? "must be a valid UUID")
					checks.push(`if (!UUID_RE.test(${strVar})) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.pattern) {
					const patIdx = patterns.push(r.pattern) - 1
					const msg = JSON.stringify(r.message ?? `must match pattern ${r.pattern}`)
					checks.push(`if (!patterns[${patIdx}].test(${strVar})) return fail(${pathExpr}, ${msg});`)
				}

				body = `
					if (typeof ${rawExpr} !== "string") return fail(${pathExpr}, "expected string");
					let ${strVar} = ${rawExpr};
					${checks.join("\n")}
					${outExpr} = ${strVar};
				`
				break
			}
			case "enum": {
				const setIdx = enumSets.push(new Set(n.values)) - 1
				const allowed = JSON.stringify(`expected one of: ${n.values.join(", ")}`)
				body = `
					if (typeof ${rawExpr} !== "string" || !enumSets[${setIdx}].has(${rawExpr})) return fail(${pathExpr}, ${allowed});
					${outExpr} = ${rawExpr};
				`
				break
			}
			case "number": {
				const numVar = nextVar("num")
				const r = n.rules
				const checks: string[] = []
				if (r?.int) {
					const msg = JSON.stringify(r.message ?? "must be an integer")
					checks.push(`if (!Number.isInteger(${numVar})) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.positive) {
					const msg = JSON.stringify(r.message ?? "must be greater than 0")
					checks.push(`if (${numVar} <= 0) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.nonnegative) {
					const msg = JSON.stringify(r.message ?? "must be >= 0")
					checks.push(`if (${numVar} < 0) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.min !== undefined) {
					const msg = JSON.stringify(r.message ?? `must be >= ${r.min}`)
					checks.push(`if (${numVar} < ${r.min}) return fail(${pathExpr}, ${msg});`)
				}
				if (r?.max !== undefined) {
					const msg = JSON.stringify(r.message ?? `must be <= ${r.max}`)
					checks.push(`if (${numVar} > ${r.max}) return fail(${pathExpr}, ${msg});`)
				}

				const parseStep = r?.coerce
					? `let ${numVar} = typeof ${rawExpr} === "string" && ${rawExpr}.trim() !== "" ? Number(${rawExpr}) : ${rawExpr};`
					: `let ${numVar} = ${rawExpr};`

				body = `
					${parseStep}
					if (typeof ${numVar} !== "number" || !Number.isFinite(${numVar})) return fail(${pathExpr}, "expected number");
					${checks.join("\n")}
					${outExpr} = ${numVar};
				`
				break
			}
			case "boolean": {
				if (n.coerce) {
					body = `
						if (typeof ${rawExpr} === "boolean") { ${outExpr} = ${rawExpr}; }
						else if (${rawExpr} === "true" || ${rawExpr} === "1") { ${outExpr} = true; }
						else if (${rawExpr} === "false" || ${rawExpr} === "0") { ${outExpr} = false; }
						else { return fail(${pathExpr}, "expected boolean"); }
					`
				} else {
					body = `if (typeof ${rawExpr} !== "boolean") return fail(${pathExpr}, "expected boolean"); ${outExpr} = ${rawExpr};`
				}
				break
			}
			case "literal": {
				const lit = JSON.stringify(n.value)
				body = `if (${rawExpr} !== ${lit}) return fail(${pathExpr}, ${JSON.stringify(`expected ${lit}`)}); ${outExpr} = ${rawExpr};`
				break
			}
			case "bigint":
				body = `
					if (typeof ${rawExpr} === "bigint") { ${outExpr} = ${rawExpr}; }
					else if (typeof ${rawExpr} === "string" || typeof ${rawExpr} === "number") {
						try { ${outExpr} = BigInt(${rawExpr}); } catch { return fail(${pathExpr}, "expected bigint"); }
					} else { return fail(${pathExpr}, "expected bigint"); }
				`
				break
			case "date":
				body = `
					if (${rawExpr} instanceof Date && !Number.isNaN(${rawExpr}.getTime())) { ${outExpr} = ${rawExpr}; }
					else if (typeof ${rawExpr} === "string" || typeof ${rawExpr} === "number") {
						const d = new Date(${rawExpr});
						if (Number.isNaN(d.getTime())) return fail(${pathExpr}, "expected ISO date");
						${outExpr} = d;
					} else { return fail(${pathExpr}, "expected ISO date"); }
				`
				break
			case "bytes":
				body = `
					if (${rawExpr} instanceof Uint8Array) { ${outExpr} = ${rawExpr}; }
					else if (typeof ${rawExpr} === "string") {
						try { ${outExpr} = b64Decode(${rawExpr}); } catch { return fail(${pathExpr}, "expected base64 bytes"); }
					} else { return fail(${pathExpr}, "expected base64 bytes"); }
				`
				break
			case "array": {
				const arrVar = nextVar("arr")
				const idxVar = nextVar("i")
				const r = n.rules
				const lenChecks: string[] = []
				if (r?.nonempty) {
					lenChecks.push(`if (${rawExpr}.length === 0) return fail(${pathExpr}, ${JSON.stringify(r.message ?? "must not be empty")});`)
				}
				if (r?.min !== undefined) {
					lenChecks.push(`if (${rawExpr}.length < ${r.min}) return fail(${pathExpr}, ${JSON.stringify(r.message ?? `must contain at least ${r.min} item(s)`)});`)
				}
				if (r?.max !== undefined) {
					lenChecks.push(`if (${rawExpr}.length > ${r.max}) return fail(${pathExpr}, ${JSON.stringify(r.message ?? `must contain at most ${r.max} item(s)`)});`)
				}

				body = `
					if (!Array.isArray(${rawExpr})) return fail(${pathExpr}, "expected array");
					${lenChecks.join("\n")}
					const ${arrVar} = new Array(${rawExpr}.length);
					for (let ${idxVar} = 0; ${idxVar} < ${rawExpr}.length; ${idxVar}++) {
						${genDecode(n.item, `${rawExpr}[${idxVar}]`, `${arrVar}[${idxVar}]`, `${pathExpr} + "[" + ${idxVar} + "]"`)}
					}
					${outExpr} = ${arrVar};
				`
				break
			}
			case "set": {
				const setVar = nextVar("set")
				const idxVar = nextVar("i")
				const tmpVar = nextVar("tmp")
				const r = n.rules
				const lenChecks: string[] = []
				if (r?.nonempty) {
					lenChecks.push(`if (${rawExpr}.length === 0) return fail(${pathExpr}, ${JSON.stringify(r.message ?? "must not be empty")});`)
				}
				if (r?.min !== undefined) {
					lenChecks.push(`if (${rawExpr}.length < ${r.min}) return fail(${pathExpr}, ${JSON.stringify(r.message ?? `must contain at least ${r.min} item(s)`)});`)
				}
				if (r?.max !== undefined) {
					lenChecks.push(`if (${rawExpr}.length > ${r.max}) return fail(${pathExpr}, ${JSON.stringify(r.message ?? `must contain at most ${r.max} item(s)`)});`)
				}

				body = `
					if (!Array.isArray(${rawExpr})) return fail(${pathExpr}, "expected array");
					${lenChecks.join("\n")}
					const ${setVar} = new Set();
					let ${tmpVar};
					for (let ${idxVar} = 0; ${idxVar} < ${rawExpr}.length; ${idxVar}++) {
						${genDecode(n.item, `${rawExpr}[${idxVar}]`, tmpVar, `${pathExpr} + "[" + ${idxVar} + "]"`)}
						${setVar}.add(${tmpVar});
					}
					${outExpr} = ${setVar};
				`
				break
			}
			case "object": {
				const objVar = nextVar("obj")
				const fields = Object.entries(n.shape)
					.map(([tsKey, child]) => {
						const wireKey = child._node.wireName ?? tsKey
						const childRaw = `${rawExpr}[${JSON.stringify(wireKey)}]`
						const childOut = `${objVar}[${JSON.stringify(tsKey)}]`
						const childPath = `${pathExpr} ? (${pathExpr} + "." + ${JSON.stringify(wireKey)}) : ${JSON.stringify(wireKey)}`
						return genDecode(child, childRaw, childOut, childPath)
					})
					.join("\n")

				body = `
					if (typeof ${rawExpr} !== "object" || ${rawExpr} === null || Array.isArray(${rawExpr})) return fail(${pathExpr}, "expected object");
					const ${objVar} = {};
					${fields}
					${outExpr} = ${objVar};
				`
				break
			}
		}

		// Append custom s.refine(...) checks if present
		if (n.refinements && n.refinements.length > 0) {
			const refineChecks = n.refinements
				.map((ref) => {
					const idx = refinements.push(ref) - 1
					return `if (!refinements[${idx}].check(${outExpr})) return fail(${pathExpr}, refinements[${idx}].message);`
				})
				.join("\n")
			body = `${body}\n${refineChecks}`
		}

		if (n.optional) {
			if (n.default) {
				const defIdx = defaults.push(n.default) - 1
				return `if (${rawExpr} === undefined || ${rawExpr} === null) { ${outExpr} = defaults[${defIdx}](); } else { ${body} }`
			}
			return `if (${rawExpr} !== undefined && ${rawExpr} !== null) { ${body} }`
		}

		return body
	}

	const encodeFn = new Function(
		"b64Encode",
		`return (value) => (${genEncode(schema, "value")});`,
	)(b64Encode) as (value: T) => unknown

	const decodeFn = new Function(
		"ok",
		"fail",
		"b64Decode",
		"defaults",
		"patterns",
		"enumSets",
		"refinements",
		"EMAIL_RE",
		"UUID_RE",
		"isValidUrl",
		`return (raw) => { let result; ${genDecode(schema, "raw", "result", '""')} return ok(result); };`,
	)(
		ok,
		fail,
		b64Decode,
		defaults,
		patterns,
		enumSets,
		refinements,
		EMAIL_RE,
		UUID_RE,
		isValidUrl,
	) as (raw: unknown) => Result<T, AppError>

	const binary = compileBinary(schema)

	return {
		"~standard": {
			version: 1,
			vendor: "@synergy-js/codec",
			validate: (value) => {
				const res = decodeFn(value)
				if (res.isOk()) return { value: res.value }
				const issues = (res.error.context?.issues as Array<{ path: string[]; message: string }>) ?? [
					{ path: [], message: res.error.message },
				]
				return { issues }
			},
		},
		encode: encodeFn,
		decode: decodeFn,
		safeParse: decodeFn,
		toJSON: (value) => JSON.stringify(encodeFn(value)),
		fromJSON: (json) => {
			try {
				return decodeFn(JSON.parse(json))
			} catch (cause) {
				return err({
					code: "SERDE_INVALID_JSON",
					message: cause instanceof Error ? cause.message : "Malformed JSON",
					cause,
				})
			}
		},
		toBinary: binary.toBinary,
		fromBinary: binary.fromBinary,
	}
}
