import {afterAll, describe, expect, it} from "bun:test"
import {s} from "@synergy-js/codec"
import {ok} from "@synergy-js/verdict"
import {mkdtempSync, rmSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {resolve} from "node:path"
import {fileURLToPath} from "node:url"
import fusionLoader from "../src/rsbuild/fusion-loader.ts"
import {FusionSeverGeneratorPlugin} from "../src/rsbuild/server-generator.ts"
import {
	buildServerAssets,
	closeTsApi,
	createClientStubs,
	createRpcHandler,
	executeRpc,
	generateHash,
	parseFns,
	parseServerFunctionStubs,
	serverFn,
	useDevServerFnHandler,
} from "../src/common"
import {vitePluginFusion} from "../src/vite"

const fixturePath = new URL("./fixtures/server-functions.ts", import.meta.url).href
const multiExportFixturePath = fileURLToPath(
	new URL("./fixtures/multi.server.ts", import.meta.url),
)

afterAll(async () => {
	await closeTsApi()
})

type HookHandler<T extends (...args: never[]) => unknown> =
	| T
	| {handler: T}

const getHookHandler = <T extends (...args: never[]) => unknown>(
	hook: HookHandler<T> | undefined,
): T | undefined => {
	if (typeof hook === "function") return hook
	return hook?.handler
}

const transformWithPlugin = async (
	plugin: ReturnType<typeof vitePluginFusion>,
	command: "serve" | "build",
	code: string,
	id: string,
): Promise<string | null> => {
	getHookHandler(plugin.configResolved)?.call({} as never, {command} as never)
	const result = await getHookHandler(plugin.transform)?.call(
		{environment: {name: "client", config: {command}}} as never,
		code,
		id,
		{} as never,
	)

	if (result === null || result === undefined) return null
	if (typeof result === "string") return result
	return result.code?.toString() ?? null
}

describe("Fusion function metadata and client stubs", () => {
	it("generates URL-safe function hashes", () => {
		const hash = generateHash(6)

		expect(hash).toHaveLength(8)
		expect(/[+/]/.test(hash)).toBe(false)
	})

	it("discovers exported declarations, default exports, and named re-exports", async () => {
		const code = `
			const privateFn = () => {}
			export function namedFunction() {}
			export const namedValue = 1, anotherValue = 2
			export default function defaultFunction() {}
			export { privateFn }
			export type Internal = string
		`

		const {exportedFns} = await parseFns("/src/example.server.ts", code)

		expect(exportedFns).toEqual([
			"namedFunction",
			"namedValue",
			"anotherValue",
			"default",
			"privateFn",
		])
	})

	it("creates client stubs and metadata for each export using the configured RPC route", async () => {
		const result = await createClientStubs(
			"/src/example.server.ts",
			"export const add = (left: number, right: number) => left + right",
			false,
		)

		expect(result.functions).toHaveLength(1)
		expect(result.functions[0]).toMatchObject({
			method: "add",
			sourcePath: "/src/example.server.ts",
		})
		expect(result.code).toContain("/fusion/rpc?id=")
		expect(result.code).toContain(`file=${encodeURIComponent("/src/example.server.ts")}`)
		expect(result.code).toContain("throw err")
	})

	it("uses production stub URLs without exposing the source path", async () => {
		const result = await createClientStubs(
			"/src/private.server.ts",
			"export const read = () => 'secret'",
			true,
		)

		expect(result.code).toContain("/fusion/rpc?id=fn_")
		expect(result.code).toContain("&method=read")
		expect(result.code).not.toContain("/src/private.server.ts")
	})

	it("generates a valid default-export stub", async () => {
		const result = await createClientStubs(
			"/src/default.server.ts",
			"export default (value: string) => value",
			false,
		)

		expect(result.functions.map((fn) => fn.method)).toEqual(["default"])
		expect(result.code).toContain("export default async (...args) =>")
	})

	it("extracts stubs for the Fusion RPC route only", async () => {
		const code = [
			'fetch("/api/functions?id=fn_a&method=alpha")',
			'fetch("/fusion/rpc?id=fn_b&method=beta")',
		].join("\n")

		expect(await parseServerFunctionStubs("/src/f.server.ts", code))
			.toEqual([{id: "fn_b", method: "beta", sourcePath: "/src/f.server.ts"}])
	})

	it("returns an empty client stub for modules without exports", async () => {
		expect(await createClientStubs("/src/empty.server.ts", "const value = 1", true))
			.toEqual({code: "", functions: []})
	})
})

describe("Fusion RPC execution", () => {
	it("executes a typed serverFn and validates/serializes its input and output", async () => {
		const add = serverFn({
			input: s.object({left: s.number(), right: s.number()}),
			output: s.number(),
			handler: ({left, right}) => left + right,
		})

		const response = await executeRpc(
			[{left: 2, right: 3}],
			() => ok(add),
		)

		expect(response.status).toBe(200)
		expect(response.contentType).toBe("application/json")
		expect(JSON.parse(String(response.body))).toEqual({result: 5})
	})

	it("rejects malformed or invalid typed RPC input with a client error", async () => {
		const add = serverFn({
			input: s.object({left: s.number(), right: s.number()}),
			handler: ({left, right}) => left + right,
		})

		const malformed = await executeRpc(
			Promise.reject(new Error("bad json")),
			() => ok(add),
		)
		expect(malformed.status).toBe(400)
		expect(JSON.parse(String(malformed.body)).error.code).toBe("INVALID_RPC_PAYLOAD")

		const invalid = await executeRpc([{left: "2", right: 3}], () => ok(add))
		expect(invalid.status).toBe(400)
	})

	it("runs plain functions with positional argument arrays and reports handler errors", async () => {
		const success = await executeRpc([2, 4], () => ok((a: number, b: number) => a * b))
		expect(JSON.parse(String(success.body))).toEqual({result: 8})

		const failure = await executeRpc([], () => ok(() => {
			throw new Error("failed")
		}))
		expect(failure.status).toBe(500)
		expect(JSON.parse(String(failure.body)).error).toMatchObject({
			code: "SERVER_FN_EXECUTION_ERROR",
			message: "failed",
		})
	})

	it("handles development module invocation and invalid exports", async () => {
		const success = await useDevServerFnHandler([2, 3], fixturePath, "add")
		expect(success.status).toBe(200)
		expect(JSON.parse(String(success.body))).toEqual({result: 5})

		const invalid = await useDevServerFnHandler([], fixturePath, "value")
		expect(invalid.status).toBe(500)
		expect(JSON.parse(String(invalid.body)).error.code).toBe("INVALID_SERVER_EXPORT")

		const missing = await useDevServerFnHandler([], `${fixturePath}.missing`, "add")
		expect(missing.status).toBe(500)
		expect(JSON.parse(String(missing.body)).error.code).toBe("MODULE_IMPORT_FAILED")
	})

	it("serves production RPC calls and caches imported modules", async () => {
		const directory = mkdtempSync(resolve(tmpdir(), "fusion-rpc-"))
		try {
			writeFileSync(
				resolve(directory, "manifest.json"),
				JSON.stringify({fn_add: {file: "./add.mjs", export: "add"}}),
			)
			writeFileSync(
				resolve(directory, "add.mjs"),
				"export const add = (left, right) => left + right",
			)
			const handler = createRpcHandler(resolve(directory, "manifest.json"))
			const makeRequest = () => new Request("http://localhost/fusion/rpc?id=fn_add", {
				method: "POST",
				headers: {"content-type": "application/json"},
				body: JSON.stringify([2, 3]),
			})

			const first = await handler(makeRequest())
			const second = await handler(makeRequest())

			expect(first.status).toBe(200)
			expect(await first.json()).toEqual({result: 5})
			expect(await second.json()).toEqual({result: 5})
		} finally {
			rmSync(directory, {recursive: true, force: true})
		}
	})

	it("returns structured errors for unsupported methods and unknown function IDs", async () => {
		const directory = mkdtempSync(resolve(tmpdir(), "fusion-rpc-"))
		try {
			const manifestPath = resolve(directory, "manifest.json")
			writeFileSync(manifestPath, "{}")
			const handler = createRpcHandler(manifestPath)
			const wrongMethod = await handler(new Request("http://localhost/fusion/rpc?id=x"))
			expect(wrongMethod.status).toBe(405)
			expect((await wrongMethod.json()).error.code).toBe("METHOD_NOT_ALLOWED")

			const missingId = await handler(new Request("http://localhost/fusion/rpc", {
				method: "POST",
				body: "[]",
			}))
			expect(missingId.status).toBe(400)
			expect((await missingId.json()).error.code).toBe("MISSING_RPC_ID")

			const unknown = await handler(new Request("http://localhost/fusion/rpc?id=unknown", {
				method: "POST",
				body: "[]",
			}))
			expect(unknown.status).toBe(404)
			expect((await unknown.json()).error.code).toBe("RPC_NOT_FOUND")
		} finally {
			rmSync(directory, {recursive: true, force: true})
		}
	})
})

describe("Fusion production assets", () => {
	it("builds a manifest and transpiled modules from discovered function metadata", async () => {
		const functions = new Map([
			[multiExportFixturePath, new Map([
				["fn_add", {id: "fn_add", method: "add", sourcePath: multiExportFixturePath}],
				["fn_multiply", {
					id: "fn_multiply",
					method: "multiply",
					sourcePath: multiExportFixturePath,
				}],
			])],
		])
		const transpileCalls: Array<[string, string]> = []
		const assets = await buildServerAssets(functions, (fileName, code) => {
			transpileCalls.push([fileName, code])
			return `compiled:${code}`
		})

		expect(assets.modules).toHaveLength(1)
		expect(assets.modules[0]?.fileName).toMatch(/^server-fn\/[a-f0-9]{12}\.js$/)
		expect(assets.modules[0]?.code).toContain("compiled:")
		expect(transpileCalls[0]?.[0]).toBe(multiExportFixturePath)
		expect(transpileCalls[0]?.[1]).toContain("export const add")
		expect(JSON.parse(assets.manifestJson)).toEqual({
			fn_add: {
				file: `./${assets.modules[0]?.fileName}`,
				export: "add",
			},
			fn_multiply: {
				file: `./${assets.modules[0]?.fileName}`,
				export: "multiply",
			},
		})
	})
})

describe("Fusion Rsbuild integration", () => {
	const sourcePath = "/src/example.server.ts"
	const source = "export const add = (left: number, right: number) => left + right"

	it("transforms dev and production server modules with the Fusion RPC route", async () => {
		const createOutput = async (mode: string) => fusionLoader.call({
			resourcePath: sourcePath,
			mode,
		} as never, source)

		const devOutput = await createOutput("development")
		expect(devOutput).toContain("/fusion/rpc?id=fn_")
		expect(devOutput).toContain(`file=${encodeURIComponent(sourcePath)}`)

		const productionOutput = await createOutput("production")
		expect(productionOutput).toContain("/fusion/rpc?id=fn_")
		expect(productionOutput).not.toContain(sourcePath)
	})

	it("runs the server asset build only for production and emits module plus manifest assets", async () => {
		let captureCompilation: ((compilation: never) => void) | undefined
		let processAssets: (() => Promise<void>) | undefined
		const emitted = new Map<string, string>()
		const compilation = {
			modules: [{
				resource: multiExportFixturePath,
				originalSource: () => ({
					source: () => [
						'export const add = (...args) => fetch("/fusion/rpc?id=fn_add&method=add")',
						'export const multiply = (...args) => fetch("/fusion/rpc?id=fn_multiply&method=multiply")',
					].join("\n"),
				}),
			}],
			hooks: {
				processAssets: {
					tapPromise: (_options: unknown, callback: () => Promise<void>) => {
						processAssets = callback
					},
				},
			},
			emitAsset: (name: string, asset: {source: () => string}) => {
				emitted.set(name, asset.source())
			},
		}
		const compiler = {
			hooks: {
				thisCompilation: {
					tap: (_name: string, callback: (compilation: never) => void) => {
						captureCompilation = callback
					},
				},
				done: {
					tapPromise: (_name: string, callback: () => Promise<void>) => {
						void callback
					},
				},
			},
			watchMode: true,
		}
		const plugin = new FusionSeverGeneratorPlugin(
			{action: "build"} as never,
		)

		try {
			plugin.apply(compiler as never)
			captureCompilation?.(compilation as never)
			await processAssets?.()

			expect([...emitted.keys()].some((name) => name.startsWith("server-fn/"))).toBe(true)
			expect(emitted.has("fusion-manifest.json")).toBe(true)
			expect(Object.keys(JSON.parse(emitted.get("fusion-manifest.json")!))).toEqual([
				"fn_add",
				"fn_multiply",
			])
		} finally {
			await closeTsApi()
		}
	})
})

describe("Fusion Vite integration", () => {
	it("transforms server modules into dev stubs at the Fusion RPC endpoint", async () => {
		const transformed = await transformWithPlugin(
			vitePluginFusion(),
			"serve",
			"export const greet = (name: string) => `Hello ${name}`",
			"/src/greeting.server.ts",
		)

		expect(transformed).toContain("export const greet")
		expect(transformed).toContain("/fusion/rpc?id=fn_")
		expect(transformed).toContain(`file=${encodeURIComponent("/src/greeting.server.ts")}`)
	})

	it("does not transform non-server or dependency modules", async () => {
		const plugin = vitePluginFusion()
		expect(await transformWithPlugin(
			plugin,
			"serve",
			"export const value = 1",
			"/src/example.ts",
		))
			.toBeNull()
		expect(await transformWithPlugin(
			plugin,
			"serve",
			"export const value = 1",
			"/app/node_modules/example.server.ts",
		)).toBeNull()
	})

	it("emits production modules and the JSON manifest from Vite", async () => {
		const plugin = vitePluginFusion()
		const transformed = await transformWithPlugin(
			plugin,
			"build",
			"export const add = (left: number, right: number) => left + right",
			multiExportFixturePath,
		)
		expect(transformed).toContain("&method=add")

		const emitted = new Map<string, string>()
		const generateBundle = getHookHandler(plugin.generateBundle)
		expect(generateBundle).toBeDefined()

		await generateBundle?.call(
			{
				error(message: string): never {
					throw new Error(message)
				},
				emitFile(asset: {fileName: string; source: string}) {
					emitted.set(asset.fileName, asset.source)
				},
			} as never,
			{} as never,
			{
				"entry.js": {
					type: "chunk",
					moduleIds: [multiExportFixturePath],
				},
			} as never,
			true,
		)

		expect(emitted.has("fusion-manifest.json")).toBe(true)
		const manifest = JSON.parse(emitted.get("fusion-manifest.json")!)
		expect(Object.values(manifest)).toEqual([
			expect.objectContaining({export: "add"}),
		])
		expect([...emitted.keys()].some((name) => name.startsWith("server-fn/"))).toBe(true)
	})
})
