import {defineConfig} from "@rsbuild/core"
import {rsbuildFusionPlugin} from "@synergy-js/fusion/rsbuild"
import {pluginBabel} from "@rsbuild/plugin-babel"
import {pluginSolid} from "@rsbuild/plugin-solid"
import {pluginTailwindcss} from "@rsbuild/plugin-tailwindcss"

export default defineConfig({
	server: {
		port: 8010,
	},
	plugins: [
		rsbuildFusionPlugin(),
		pluginBabel({
			include: /\.(?:jsx|tsx)$/,
		}),
		pluginSolid(),
		pluginTailwindcss(),
	],
})