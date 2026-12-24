import { afterAll, describe, expect, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import fusionLoader from "../rsbuild/src/loaders/fusion-loader.ts"
import { FusionSeverGeneratorPlugin } from "../rsbuild/src/plugins/server-generator.ts"
import { closeTsApi } from "../common/src/ts-api.ts"
import {
	generateHash,
	parseFns,
	parseServerFunctionStubs,
	useDevServerFnHandler,
} from "../common/src/utils.ts"
import { fusionPlugin } from "../vite/src/index.ts"

const fixturePath = new URL("./fixtures/server-functions.ts", import.meta.url).href
const multiExportFixturePath = fileURLToPath(
	new URL("./fixtures/multi.server.ts", import.meta.url),
)

afterAll(async () => {
	await closeTsApi()
})

type HookHandler<T extends (...args: never[]) => unknown> = | T | { handler: T }

const getHookHandler = <T extends (...args: never[]) => unknown>(
	hook: HookHandler<T> | undefined,
): T | undefined => {
	if (typeof hook === "function") {
		return hook
	}
	return hook?.handler
}

const transformWithPlugin = async (
	plugin: ReturnType<typeof fusionPlugin>,
	command: "serve" | "build",
	code: string,
	id: string,
): Promise<string | null> => {
	getHookHandler(plugin.configResolved)?.call({} as never, { command } as never)

	const result = await getHookHandler(plugin.transform)?.call(
		{ environment: { name: "client", config: { command } } } as never,
		code,
		id,
		{} as never,
	)

	if (result === null || result === undefined) {
		return null
	}
	if (typeof result === "string") {
		return result
	}
	return result.code?.toString() ?? null
}

describe("Fusion's Utilities", () => {
	it("generates URL-safe function hashes", () => {
		const hash = generateHash(6)

		expect(hash.length).toBe(8)
		expect(/[+/]/.test(hash)).toBe(false)
	})

	it("discovers named, variable, default, and re-exported functions", async () => {
		const code = `
			const privateFn = () => {}
			export function namedFunction() {}
			export const namedValue = 1, anotherValue = 2
			export default function defaultFunction() {}
			export { privateFn }
		`

		const { exportedFns } = await parseFns("/src/example.server.ts", code)

		expect(exportedFns).toEqual([
			"namedFunction",
			"namedValue",
			"anotherValue",
			"default",
			"privateFn",
		])
	})

	it("extracts production function IDs from transformed module stubs", async () => {
		const functions = await parseServerFunctionStubs(
			"/src/example.server.ts",
			'export const add = (...args) => fetch("/fusion/rpc?id=fn_abc_add&method=add")',
		)

		expect(functions).toEqual([
			{ id: "fn_abc_add", method: "add", sourcePath: "/src/example.server.ts" },
		])
	})

	it("extracts every server stub from a multi-export module", async () => {
		const functions = await parseServerFunctionStubs(
			"/src/example.server.ts",
			[
				'export const add = (...args) => fetch("/fusion/rpc?id=fn_abc_add&method=add")',
				'export const multiply = (...args) => fetch("/fusion/rpc?id=fn_abc_multiply&method=multiply")',
			].join("\n"),
		)

		expect(functions).toEqual([
			{ id: "fn_abc_add", method: "add", sourcePath: "/src/example.server.ts" },
			{ id: "fn_abc_multiply", method: "multiply", sourcePath: "/src/example.server.ts" },
		])
	})

	it("invokes a development server function and serializes its result", async () => {
		const response = await useDevServerFnHandler(
			new Request("http://localhost/fusion/rpc", {
				method: "POST",
				body: JSON.stringify([2, 3]),
			}),
			fixturePath,
			"add",
		)

		expect(response.status).toBe(200)
		expect(await response.json()).toEqual({ result: 5 })
	})

	it("returns an error when the requested export is not a function", async () => {
		const response = await useDevServerFnHandler(
			new Request("http://localhost/fusion/rpc", {
				method: "POST",
				body: JSON.stringify([]),
			}),
			fixturePath,
			"value",
		)

		expect(response.status).toBe(500)
		expect(await response.json()).toEqual({
			error: {
				code: "INVALID_SERVER_EXPORT",
				message: `Export 'value' in ${fixturePath} is not an executable function.`,
			},
		})
	})

	it("returns an error when the server module cannot be imported", async () => {
		const response = await useDevServerFnHandler(
			new Request("http://localhost/fusion/rpc", {
				method: "POST",
				body: JSON.stringify([]),
			}),
			`${fixturePath}.missing`,
			"add",
		)

		expect(response.status).toBe(500)
		expect((await response.json()).error.message).toBeTruthy()
	})
})

describe("Fusion's Rsbuild Loader", () => {
	const sourcePath = "/src/example.server.ts"
	const source = `
		export function add(left: number, right: number) {
			return left + right
		}
	`

	it("replaces development exports with RPC stubs containing the source path", async () => {
		const context = {
			resourcePath: sourcePath,
			mode: "development",
			getOptions: () => ({ preset: "bun" }),
		}

		const output = await fusionLoader.call(context as never, source)

		expect(output).toContain("export const add")
		expect(output).toContain("/fusion/rpc?id=fn_")
		expect(output).toContain(`&file=${encodeURIComponent(sourcePath)}&method=add`)
	})

	it("omits source paths from production stubs", async () => {
		const context = {
			resourcePath: sourcePath,
			mode: "production",
			getOptions: () => ({ preset: "bun" }),
		}

		const output = await fusionLoader.call(context as never, source)

		expect(output).toContain("/fusion/rpc?id=fn_")
		expect(output).toContain("&method=add")
		expect(output).not.toContain(sourcePath)
	})

	it("generates a client stub for every named server export", async () => {
		const context = {
			resourcePath: sourcePath,
			mode: "development",
			getOptions: () => ({ preset: "bun" }),
		}
		const output = await fusionLoader.call(
			context as never,
			`
				export function add(left: number, right: number) {
					return left + right
				}
				export const multiply = (left: number, right: number) => left * right
				export const subtract = (left: number, right: number) => left - right
			`,
		)

		expect(output.match(/export const /g)).toHaveLength(3)
		expect(output).toContain("&method=add")
		expect(output).toContain("&method=multiply")
		expect(output).toContain("&method=subtract")
	})

	it("configures child compiler entry with callable mappings for every export", async () => {
		const clientSource = await fusionLoader.call(
			{
				resourcePath: multiExportFixturePath,
				mode: "production",
				getOptions: () => ({ preset: "bun" }),
			} as never,
			`
				export const add = (left: number, right: number) => left + right
				export const multiply = (left: number, right: number) => left * right
			`,
		)
		let captureCompilation: ((compilation: never) => void) | undefined
		let processAssets: (() => Promise<void>) | undefined
		let capturedEntry: string | undefined

		const childCompiler = {
			runAsChild: (
				callback: (
					err: Error | null,
					entries?: unknown,
					childCompilation?: { errors: Error[] },
				) => void,
			) => callback(null, [], { errors: [] }),
		}

		const compilation = {
			modules: [
				{
					resource: multiExportFixturePath,
					originalSource: () => ({ source: () => clientSource }),
				},
			],
			hooks: {
				processAssets: {
					tapPromise: (_options: unknown, callback: () => Promise<void>) => {
						processAssets = callback
					},
				},
			},
			createChildCompiler: () => childCompiler,
		}

		const compiler = {
			context: "/src",
			hooks: {
				thisCompilation: {
					tap: (_name: string, callback: (compilation: never) => void) => {
						captureCompilation = callback
					},
				},
				done: {
					tapPromise: (_name: string, _callback: () => Promise<void>) => {},
				},
			},
			rspack: {
				ExternalsPlugin: class {},
				EntryPlugin: class {
					constructor(_context: string, entry: string) {
						capturedEntry = decodeURIComponent(
							entry.replace("data:text/javascript;charset=utf-8,", ""),
						)
					}
					apply() {}
				},
			},
			webpack: { Compilation: { PROCESS_ASSETS_STAGE_ADDITIONS: 0 } },
		}

		const outputDirectory = mkdtempSync(resolve(tmpdir(), "fusion-multi-export-"))
		const pluginDirectory = fileURLToPath(new URL("../rsbuild/src", import.meta.url))
		const plugin = new FusionSeverGeneratorPlugin(
			pluginDirectory,
			{ action: "build", distPath: outputDirectory } as never,
			{ preset: "bun" },
		)

		try {
			plugin.apply(compiler as never)
			captureCompilation?.(compilation as never)
			await processAssets?.()

			expect(capturedEntry).toBeDefined()
			expect(capturedEntry).toContain(JSON.stringify(multiExportFixturePath))
			expect(capturedEntry).toContain('["add"]')
			expect(capturedEntry).toContain('["multiply"]')
			expect(capturedEntry!.match(/serverFns\.set\(/g)).toHaveLength(2)
			expect(capturedEntry).toContain('import createServer from "@synergy-js/fusion-common/templates/bun.js"')
			expect(capturedEntry).toContain("export default createServer(serverFns)")
		} finally {
			rmSync(outputDirectory, { recursive: true, force: true })
		}
	})
})

describe("Fusion's Vite plugin", () => {
	it("transforms development server modules into stubs with their source path", async () => {
		const plugin = fusionPlugin({ preset: "bun" })
		const transformed = await transformWithPlugin(
			plugin,
			"serve",
			"export const greet = (name: string) => `Hello ${name}`",
			"/src/greeting.server.ts",
		)

		expect(transformed).not.toBeNull()
		expect(transformed).toContain("export const greet")
		expect(transformed).toContain(
			`file=${encodeURIComponent("/src/greeting.server.ts")}`,
		)
	})

	it("does not transform non-server files", async () => {
		const plugin = fusionPlugin({ preset: "bun" })
		const transformed = await transformWithPlugin(
			plugin,
			"serve",
			"export const value = 1",
			"/src/example.ts",
		)

		expect(transformed).toBeNull()
	})

	it("uses function IDs for production RPC routing", async () => {
		const plugin = fusionPlugin({ preset: "bun" })
		const transformed = await transformWithPlugin(
			plugin,
			"build",
			"export const greet = () => 'hello'",
			"/src/greeting.server.ts",
		)

		expect(transformed).toContain("/fusion/rpc?id=fn_")
		expect(transformed).toContain("&method=greet")
		expect(transformed).not.toContain("/src/greeting.server.ts")
	})
})
