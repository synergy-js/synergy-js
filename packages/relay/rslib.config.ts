import { defineConfig } from "@rslib/core"
import {RsdoctorRspackPlugin} from "@rsdoctor/core"

export default defineConfig({
	lib: [
		{
			id: "chrono-bus",
			bundle: false,
			format: "esm",
			syntax: "esnext",
			dts: true,
			source: {
				entry: {
					index: "src/**"
				}
			},
			output: {
				minify: true
			}
		},
	],
	tools: {
		rspack: {
			plugins: [
				process.env.RSDOCTOR === 'true' &&
				new RsdoctorRspackPlugin({
					server: {
						port: 8000
					}
				}),
			]
		}
	}
})
