import type { RsbuildPlugin } from "@rsbuild/core"
import {resolve} from "node:path"
import {
	closeTsApi,
	useServerFnMiddleware,
} from "../common"
import { FusionSeverGeneratorPlugin } from "./server-generator"

export const rsbuildFusionPlugin = (): RsbuildPlugin => ({
	name: "synergy:fusion",

	setup(api) {
		api.onBeforeStartDevServer(({ server }) => {
			useServerFnMiddleware(server.middlewares)
		})

		api.modifyBundlerChain((chain) => {
			chain.module
				.rule("fusion-server-fn")
				.test(/\.server\.ts$/)
				.use("fusion-loader")
				.loader(resolve(import.meta.dirname, "fusion-loader.js"))
		})

		api.modifyRspackConfig((config) => {
			config.plugins ??= []
			config.plugins.push(
				new FusionSeverGeneratorPlugin(api.context),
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
