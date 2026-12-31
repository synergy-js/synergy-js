import type { RsbuildPlugin, Rspack } from "@rsbuild/core"
import { type ChildProcess, spawn } from "node:child_process"
import { resolve } from "node:path"

export const watcherPlugin = (serverOutputPath = "dist/server/index.js"): RsbuildPlugin => ({
	name: "nexus-server-watcher",
	setup(api) {
		let child: ChildProcess | null = null

		const stopChild = (): void => {
			if (child && !child.killed) {
				child.kill("SIGTERM")
				child = null
			}
		}

		process.once("exit", stopChild)

		api.modifyRspackConfig((config, { environment }) => {
			if (environment.name !== "nexus") {
				return
			}

			config.plugins ??= []
			config.plugins.push({
				name: "NexusServerRestartPlugin",
				apply(compiler: Rspack.Compiler) {
					compiler.hooks.done.tap("NexusServerRestartPlugin", (stats) => {
						if (stats.hasErrors()) {
							return
						}

						stopChild()

						const entryFile = resolve(api.context.rootPath, serverOutputPath)
						child = spawn(process.execPath, [entryFile], {
							stdio: "inherit",
							env: process.env,
						})
					})
				},
			})
		})
	},
})
