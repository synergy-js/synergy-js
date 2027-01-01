import type { RsbuildPlugin } from "@rsbuild/core"
import {resolve} from "node:path"
import {
	useServerFnMiddleware,
} from "../common"
import { FusionSeverGeneratorPlugin } from "./server-generator"

export const rsbuildPluginFusion = (): RsbuildPlugin => ({
	name: "synergy:fusion",

	setup({onBeforeStartDevServer, modifyBundlerChain, modifyRspackConfig, context}) {
		onBeforeStartDevServer(({ server }) => {
			useServerFnMiddleware(server.middlewares)
		})

		modifyBundlerChain((chain) => {
			chain.module
				.rule("fusion-server-fn")
				.test(/\.server\.ts$/)
				.use("fusion-loader")
				.loader(resolve(import.meta.dirname, "fusion-loader.js"))
		})

		modifyRspackConfig((config) => {
			config.plugins ??= []
			config.plugins.push(
				new FusionSeverGeneratorPlugin(context),
			)
		})
	},
})
