import { defineConfig } from "@rslib/core"

export default defineConfig({
	lib: [
		{
			id: "fusion-common",
			bundle: false,
			format: "esm",
			syntax: "esnext",
			dts: {
				isolated: true
			},
			source: {
				entry: {
					index: "./src/**"
				}
			},
			output: {
				minify: true
			}
		},
	],
})
