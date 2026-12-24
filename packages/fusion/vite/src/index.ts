import {type Plugin, type ResolvedConfig, transformWithOxc} from "vite"
import {
	type FusionServerFunctionMetadata,
	type PluginOptions,
	closeTsApi,
	createClientStubs,
	useServerFnMiddleware, buildServerAssets, templatesDir,
} from "@synergy-js/fusion-common"

const VIRTUAL_ENTRY_ID = "\0fusion:server-entry"

export const fusionPlugin = (options: PluginOptions): Plugin => {
	let config: ResolvedConfig
	const productionFunctions = new Map<string, Map<string, FusionServerFunctionMetadata>>()

	return {
		name: "fusion",
		enforce: "pre",

		configResolved(resolvedConfig) {
			config = resolvedConfig
		},

		configureServer(server) {
			useServerFnMiddleware(server.middlewares, "/fusion/rpc")
		},

		buildStart() {
			productionFunctions.clear()
		},

		resolveId(id) {
			if (id === VIRTUAL_ENTRY_ID) {
				return VIRTUAL_ENTRY_ID
			}
			return null
		},

		load(id) {
			if (id !== VIRTUAL_ENTRY_ID) {
				return null
			}

			const lines: string[] = ["const serverFns = new Map()"]
			let index = 0

			for (const [srcFilePath, fileFunctions] of productionFunctions) {
				const modVar = `serverModule_${index++}`
				lines.push(`import * as ${modVar} from ${JSON.stringify(srcFilePath)}`)
				for (const { id: fnId, method } of fileFunctions.values()) {
					lines.push(
						`serverFns.set(${JSON.stringify(fnId)}, ${modVar}[${JSON.stringify(method)}])`,
					)
				}
			}

			const templateSpecifier = `@synergy-js/fusion-common/templates/${options.preset}.js`
			lines.push(
				`import createServer from ${JSON.stringify(templateSpecifier)}`,
				`export default createServer(serverFns)`,
			)

			return lines.join("\n")
		},

		async transform(code, id) {
			const cleanPath = id.split(/[?#]/, 1)[0]
			if (!cleanPath || !cleanPath.endsWith(".server.ts") || cleanPath.includes("node_modules")) {
				return null
			}

			const isBuild = config.command === "build"
			const { code: stubCode, functions } = await createClientStubs(
				cleanPath,
				code,
				isBuild,
			)

			if (isBuild && functions.length > 0) {
				let fileFunctions = productionFunctions.get(cleanPath)
				if (!fileFunctions) {
					fileFunctions = new Map()
					productionFunctions.set(cleanPath, fileFunctions)
				}
				for (const fn of functions) {
					fileFunctions.set(fn.id, fn)
				}
			}

			return {
				code: stubCode,
				map: null,
			}
		},

		async generateBundle() {
			if (config.command !== "build") {
				return
			}

			if (productionFunctions.size === 0) {
				this.error("[Fusion] Did not find any server functions")
			}

			const { entryCode, modules } = await buildServerAssets(
				productionFunctions,
				`${templatesDir}/${options.preset}.js`,
				async (fileName, code) =>
					(await transformWithOxc(code, fileName, { lang: "ts", target: "esnext" })).code,
			)

			for (const mod of modules) {
				this.emitFile({ type: "asset", fileName: mod.fileName, source: mod.code })
			}

			this.emitFile({ type: "asset", fileName: "index.js", source: entryCode })
		},

		async closeBundle() {
			await closeTsApi()
		},
	}
}
