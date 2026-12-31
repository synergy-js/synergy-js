import type { Rspack } from "@rsbuild/core"
import { createClientStubs} from "../common"

export default async function fusionLoader(
	this: Rspack.LoaderContext,
	code: string,
): Promise<string> {
	const { code: stubCode } = await createClientStubs(
		this.resourcePath,
		code,
		this.mode === "production",
	)

	return stubCode
}