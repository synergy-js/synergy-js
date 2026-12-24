import type { RsbuildPlugin } from "@rsbuild/core"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import {
	type PluginOptions,
	closeTsApi,
	useServerFnMiddleware,
} from "@synergy-js/fusion-common"
import { FusionSeverGeneratorPlugin } from "./plugins/server-generator.ts"

const currentDir = dirname(fileURLToPath(import.meta.url))
const loaderPath = fileURLToPath(new URL("./loaders/fusion-loader.ts", import.meta.url))

export const fusionPlugin = (options: PluginOptions): RsbuildPlugin => ({
	name: "synergy:fusion",

	setup(api) {
		api.onBeforeStartDevServer(({ server }) => {
			useServerFnMiddleware(server.middlewares, "/fusion/rpc")
		})

		api.modifyBundlerChain((chain) => {
			chain.module
				.rule("fusion-server-fn")
				.test(/\.server\.ts$/)
				.use("fusion-loader")
				.loader(loaderPath)
				.options(options)
		})

		api.modifyRspackConfig((config) => {
			config.plugins ??= []
			config.plugins.push(
				new FusionSeverGeneratorPlugin(currentDir, api.context, options),
			)
		})

		api.onCloseBuild(async () => {
			await closeTsApi()
		})

		api.onCloseDevServer(async () => {
			await closeTsApi()
		})
	},
})
