import {createRsbuild, loadConfig, mergeRsbuildConfig} from "@rsbuild/core"
import type {ResolvedNexusConfig} from "./config.ts"
import {watcherPlugin} from "./watcher-plugin.ts"

export const initRsbuild = async (
	config: ResolvedNexusConfig,
	watch: boolean,
): Promise<(() => Promise<void>) | void> => {
	const {content} = await loadConfig()
	const hasWeb = Boolean(config.clientEntry)

	const rsbuild = await createRsbuild({
		config: mergeRsbuildConfig(content, {
			plugins: watch ? [watcherPlugin("dist/server/index.js")] : [],
			environments: {
				nexus: {
					source: {
						entry: {
							index: config.serverEntry,
						},
					},
					output: {
						cleanDistPath: true,
						autoExternal: {
							devDependencies: true,
							dependencies: true,
						},
						minify: true,
						target: "node",
						distPath: "dist/server",
					},
				},
				...(hasWeb && {
					web: {
						source: {
							entry: {
								index: config.clientEntry!,
							},
						},
						output: {
							target: "web",
							distPath: "dist/client",
						},
					},
				}),
			},
		}),
	})

	if (!watch) {
		await rsbuild.build()
		return
	}

	if (hasWeb) {
		const {server} = await rsbuild.startDevServer()
		return () => server.close()
	}

	const {close} = await rsbuild.build({watch: true})
	return close
}