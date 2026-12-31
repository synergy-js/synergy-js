import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import type {
	FusionServerFunctionMetadata,
	GeneratedServerAssets,
	ServerFunctionManifest,
} from "./types.ts"

export const buildServerAssets = async (
	productionFunctions: Map<string, Map<string, FusionServerFunctionMetadata>>,
	transpile: (fileName: string, code: string) => Promise<string> | string,
): Promise<GeneratedServerAssets> => {
	const manifest: ServerFunctionManifest = {}
	const modules: Array<{ fileName: string; code: string }> = []

	for (const [srcFilePath, fileFunctions] of productionFunctions) {
		const serverFnSource = readFileSync(srcFilePath, "utf-8")
		const moduleId = createHash("sha256")
			.update(srcFilePath)
			.digest("hex")
			.slice(0, 12)

		const assetPath = `server-fn/${moduleId}.js`
		const transpiledCode = await transpile(srcFilePath, serverFnSource)
		modules.push({ fileName: assetPath, code: transpiledCode })

		for (const { id, method } of fileFunctions.values()) {
			manifest[id] = {
				file: `./${assetPath}`,
				export: method,
			}
		}
	}

	return {
		manifestJson: JSON.stringify(manifest, null, 2),
		modules,
	}
}
