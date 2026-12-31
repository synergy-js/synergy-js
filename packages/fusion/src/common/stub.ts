import { randomBytes } from "node:crypto"
import { parseFns } from "./ast.ts"
import { type ClientStubResult, type FusionServerFunctionMetadata, DEFAULT_RPC_ROUTE } from "./types.ts"

export const generateHash = (length: number): string => {
	return randomBytes(length).toString("base64url")
}

export const createClientStubs = async (
	filePath: string,
	sourceCode: string,
	isBuild: boolean
): Promise<ClientStubResult> => {
	const fileHash = generateHash(6)
	const clientSource: string[] = []
	const functions: FusionServerFunctionMetadata[] = []
	const { exportedFns } = await parseFns(filePath, sourceCode)

	for (const exportedFn of exportedFns) {
		const fnId = `fn_${fileHash}_${exportedFn}`
		functions.push({ id: fnId, method: exportedFn, sourcePath: filePath })

		const fnUrl = isBuild
			? `${DEFAULT_RPC_ROUTE}?id=${fnId}&method=${exportedFn}`
			: `${DEFAULT_RPC_ROUTE}?id=${fnId}&file=${encodeURIComponent(filePath)}&method=${exportedFn}`

		const exportSignature =
			exportedFn === "default"
				? "export default async (...args) => {"
				: `export const ${exportedFn} = async (...args) => {`

		clientSource.push(`
			${exportSignature}
				const res = await fetch("${fnUrl}", {
					method: "POST",
					headers: {"Content-Type": "application/json"},
					body: JSON.stringify(args)
				});
				const data = await res.json()
				if (!res.ok) {
					const err = new Error(data?.error?.message ?? "Server function failed")
					if (data?.error?.code) err.code = data.error.code
					throw err
				}
				return data.result
			}
		`)
	}

	return {
		code: clientSource.join("\n"),
		functions,
	}
}
