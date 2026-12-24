import {defineConfig} from "@rslib/core"
import {RsdoctorRspackPlugin} from "@rsdoctor/core"

export default defineConfig({
	lib: [
		{
			id: "fusion-common",
			bundle: false,
			format: "esm",
			syntax: "esnext",
			dts: {
				isolated: true,
			},
			source: {
				entry: {
					index: "src/**",
				},
			},
			output: {
				minify: true
			}
		},
	],
	tools: {
		rspack(config, {appendPlugins}) {
			// Only register the plugin when RSDOCTOR is true, as the plugin will increase the build time.
			if (process.env.RSDOCTOR === "true") {
				appendPlugins(
					new RsdoctorRspackPlugin({
						server: {
							port: 8000
						}
					}),
				)
			}
		},
	},
})
