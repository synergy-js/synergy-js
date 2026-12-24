import type { Rspack } from "@rsbuild/core"
import { createClientStubs, type PluginOptions } from "@synergy-js/fusion-common"

export default async function fusionLoader(
	this: Rspack.LoaderContext<PluginOptions>,
	code: string,
): Promise<string> {
	const { code: stubCode } = await createClientStubs(
		this.resourcePath,
		code,
		this.mode === "production",
	)

	return stubCode
}
