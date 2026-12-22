import {defineConfig} from "@rsbuild/core"
import {fusionPlugin} from "@synergy-js/fusion-rsbuild"
import {pluginBabel} from "@rsbuild/plugin-babel"
import {pluginSolid} from "@rsbuild/plugin-solid"
import {pluginTailwindcss} from "@rsbuild/plugin-tailwindcss"

export default defineConfig({
	server: {
		port: 8010,
	},
	plugins: [
		fusionPlugin({
			preset: "bun",
			logLevel: "normal",
		}),
		pluginBabel({
			include: /\.(?:jsx|tsx)$/,
		}),
		pluginSolid(),
		pluginTailwindcss(),
	],
})