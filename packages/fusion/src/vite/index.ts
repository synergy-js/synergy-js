import { type Plugin, type ResolvedConfig, transformWithOxc } from "vite"
import {
	type FusionServerFunctionMetadata,
	buildServerAssets,
	closeTsApi,
	createClientStubs,
	useServerFnMiddleware,
} from "../common/index.ts"

const stripQuery = (id: string): string => id.replace(/[?#].*$/, "")

export const vitePluginFusion = (): Plugin => {
	let config: ResolvedConfig
	const transformed = new Map<string, Map<string, FusionServerFunctionMetadata>>()

	return {
		name: "fusion",
		enforce: "pre",

		configResolved(resolvedConfig) {
			config = resolvedConfig
		},

		configureServer(server) {
			useServerFnMiddleware(server.middlewares)
		},

		buildStart() {
			transformed.clear()
		},

		async transform(code, id) {
			const filePath = stripQuery(id)
			if (!filePath.endsWith(".server.ts") || filePath.includes("node_modules")) {
				return null
			}

			const isBuild = config.command === "build"
			const { code: stubCode, functions } = await createClientStubs(filePath, code, isBuild)

			if (isBuild && functions.length > 0) {
				transformed.set(filePath, new Map(functions.map((fn) => [fn.id, fn])))
			}

			return { code: stubCode, map: null }
		},

		async generateBundle(_, bundle) {
			if (config.command !== "build") {
				return
			}

			const productionFunctions = new Map<string, Map<string, FusionServerFunctionMetadata>>()

			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== "chunk") continue
				for (const modId of chunk.moduleIds) {
					const filePath = stripQuery(modId)
					const fns = transformed.get(filePath)
					if (fns && !productionFunctions.has(filePath)) {
						productionFunctions.set(filePath, fns)
					}
				}
			}

			if (productionFunctions.size === 0) {
				this.error("[Fusion] Did not find any server functions")
			}

			const { manifestJson, modules } = await buildServerAssets(
				productionFunctions,
				async (fileName, code) =>
					(await transformWithOxc(code, fileName, { lang: "ts", target: "esnext" })).code,
			)

			for (const mod of modules) {
				this.emitFile({ type: "asset", fileName: mod.fileName, source: mod.code })
			}

			this.emitFile({ type: "asset", fileName: "fusion-manifest.json", source: manifestJson })
		},

		async closeBundle() {
			if (!this.meta.watchMode) {
				await closeTsApi()
			}
		},
	}
}
