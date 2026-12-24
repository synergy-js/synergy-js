import { type RsbuildContext, type Rspack, rspack } from "@rsbuild/core"
import { mkdirSync } from "node:fs"
import {
	type FusionServerFunctionMetadata,
	type PluginOptions,
	buildServerAssets,
	closeTsApi,
	parseServerFunctionStubs,
	templatesDir,
} from "@synergy-js/fusion-common"

export class FusionSeverGeneratorPlugin {
	private readonly _name = "FusionSeverGeneratorPlugin"
	private readonly _context: RsbuildContext
	private readonly _options: PluginOptions

	constructor(
		_templateDirectory: string,
		context: RsbuildContext,
		options: PluginOptions,
	) {
		this._context = context
		this._options = options
	}

	apply(compiler: Rspack.Compiler): void {
		const { RawSource } = compiler.rspack.sources

		compiler.hooks.thisCompilation.tap(
			this._name,
			(compilation: Rspack.Compilation) => {
				compilation.hooks.processAssets.tapPromise(
					{
						name: this._name,
						stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONS,
					},
					async () => {
						if (this._context.action !== "build") {
							return
						}

						mkdirSync(`${this._context.distPath}/server-fn`, { recursive: true })

						const productionFunctions = new Map<
							string,
							Map<string, FusionServerFunctionMetadata>
						>()

						for (const module of compilation.modules) {
							if (!("resource" in module) || typeof module.resource !== "string") {
								continue
							}

							const sourcePath = module.resource.split(/[?#]/, 1)[0]
							if (!sourcePath || !sourcePath.endsWith(".server.ts")) {
								continue
							}

							const moduleSource = module.originalSource()
							if (!moduleSource) {
								continue
							}

							const stubs = await parseServerFunctionStubs(
								sourcePath,
								moduleSource.source().toString(),
							)

							if (stubs.length > 0) {
								let fileFunctions = productionFunctions.get(sourcePath)
								if (!fileFunctions) {
									fileFunctions = new Map()
									productionFunctions.set(sourcePath, fileFunctions)
								}
								for (const fn of stubs) {
									fileFunctions.set(fn.id, fn)
								}
							}
						}

						if (productionFunctions.size === 0) {
							throw new Error("[Fusion] Did not find any server functions")
						}

						const templatePath = `${templatesDir}/${this._options.preset}.js`

						const { entryCode, modules } = await buildServerAssets(
							productionFunctions,
							templatePath,
							(fileName, code) =>
								rspack.experiments.swc.transformSync(code, {
									filename: fileName,
									jsc: {
										parser: { syntax: "typescript" },
										target: "esnext",
										transform: { optimizer: { simplify: false } },
										minify: { mangle: false },
										experimental: { keepImportAssertions: true },
										keepClassNames: true,
									},
									module: { type: "nodenext" },
								}).code,
						)

						for (const mod of modules) {
							compilation.emitAsset(mod.fileName, new RawSource(mod.code))
						}

						compilation.emitAsset("index.js", new RawSource(entryCode))
					},
				)
			},
		)

		compiler.hooks.done.tapPromise(this._name, async () => {
			await closeTsApi()
		})
	}
}
