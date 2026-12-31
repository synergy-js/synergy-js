import { defineConfig } from "@rslib/core"

export default defineConfig({
	lib: [
		{
			id: "nexus",
			bundle: false,
			format: "esm",

			syntax: "esnext",
			dts: true,
			source: {
				entry: {
					index: ["src/adapters/**", "src/core/**", "src/router/**", "src/rpc-client/**", "src/*.ts"]
				}
			},
			output: {
				minify: true
			}
		},
	],
})
