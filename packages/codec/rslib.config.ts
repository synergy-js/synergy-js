import { defineConfig } from "@rslib/core"

export default defineConfig({
	lib: [
		{
			id: "tap",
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
