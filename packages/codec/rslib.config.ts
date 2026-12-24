import { defineConfig } from "@rslib/core"

export default defineConfig({
	lib: [
		{
			id: "codec",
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
})
