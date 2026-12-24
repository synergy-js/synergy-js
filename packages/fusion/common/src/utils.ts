import {createHash, randomBytes} from "node:crypto"
import {readFileSync} from "node:fs"
import { SyntaxKind, type Node } from "typescript/ast"
import {
	isCallExpression,
	isExportAssignment,
	isExportDeclaration,
	isFunctionDeclaration,
	isIdentifier,
	isNamedExports,
	isNoSubstitutionTemplateLiteral,
	isStringLiteral,
	isVariableStatement,
} from "typescript/ast/is"
import {
	err,
	isAppError,
	ok,
	tryAsync,
	type AppError,
	type Result,
} from "@synergy-js/verdict"
import { useTsApi } from "./ts-api.ts"
import type {
	ClientStubResult,
	FusionServerFunctionMetadata,
	ServerModule,
} from "./types.ts"

export const generateHash = (length: number): string => {
	return randomBytes(length).toString("base64url")
}

/**
 * Extract all runtime exports (functions, constants, re-exports, default) from a `.server.ts` module.
 */
export const parseFns = async (
	fileName: string,
	code: string,
): Promise<{ exportedFns: string[] }> => {
	const exportedFns: string[] = []
		await using sourceFile = await useTsApi().createSourceFile(fileName, code)

	for (const node of sourceFile.sourceFile.getChildren()) {
		const statements =
			node.kind === SyntaxKind.SyntaxList ? node.getChildren() : [node]

		for (const stmt of statements) {
			if (
				isExportDeclaration(stmt) &&
				!stmt.isTypeOnly &&
				stmt.exportClause &&
				isNamedExports(stmt.exportClause)
			) {
				for (const spec of stmt.exportClause.elements) {
					if (!spec.isTypeOnly) {
						exportedFns.push(spec.name.text)
					}
				}
				continue
			}

			if (isExportAssignment(stmt) && !stmt.isExportEquals) {
				exportedFns.push("default")
				continue
			}

			const modifiers =
				"modifiers" in stmt && Array.isArray(stmt.modifiers)
					? stmt.modifiers
					: []
			const hasExport = modifiers.some(
				(m) => m.kind === SyntaxKind.ExportKeyword,
			)
			if (!hasExport) continue

			const isDefault = modifiers.some(
				(m) => m.kind === SyntaxKind.DefaultKeyword,
			)
			if (isDefault) {
				exportedFns.push("default")
				continue
			}

			if (isFunctionDeclaration(stmt) && stmt.name && isIdentifier(stmt.name)) {
				exportedFns.push(stmt.name.text)
			}

			if (isVariableStatement(stmt)) {
				for (const decl of stmt.declarationList.declarations) {
					if (isIdentifier(decl.name)) {
						exportedFns.push(decl.name.text)
					}
				}
			}
		}
	}

	return { exportedFns }
}

/**
 * Extract production function IDs and method names from transformed client stubs.
 */
export const parseServerFunctionStubs = async (
	sourcePath: string,
	code: string,
): Promise<FusionServerFunctionMetadata[]> => {
	const functions: FusionServerFunctionMetadata[] = []
		await using sourceFile = await useTsApi().createSourceFile(sourcePath, code)

	const visit = (node: Node): void => {
		if (
			isCallExpression(node) &&
			isIdentifier(node.expression) &&
			node.expression.text === "fetch"
		) {
			const firstArg = node.arguments[0]
			if (
				firstArg &&
				(isStringLiteral(firstArg) || isNoSubstitutionTemplateLiteral(firstArg))
			) {
				const urlString = firstArg.text
				if (urlString.startsWith("/fusion/rpc?")) {
					const params = new URL(urlString, "http://localhost").searchParams
					const id = params.get("id")
					const method = params.get("method")

					if (id && method) {
						functions.push({ id, method, sourcePath })
					}
				}
			}
		}

		for (const child of node.getChildren()) {
			visit(child)
		}
	}

	visit(sourceFile.sourceFile)
	return functions
}

/**
 * Replace `.server.ts` exports with client-side RPC `fetch` stubs.
 */
export const createClientStubs = async (
	filePath: string,
	sourceCode: string,
	isBuild: boolean,
): Promise<ClientStubResult> => {
	const fileHash = generateHash(6)
	const clientSource: string[] = []
	const functions: FusionServerFunctionMetadata[] = []
	const { exportedFns } = await parseFns(filePath, sourceCode)

	for (const exportedFn of exportedFns) {
		const fnId = `fn_${fileHash}_${exportedFn}`
		functions.push({ id: fnId, method: exportedFn, sourcePath: filePath })

		const fnUrl = isBuild
			? `/fusion/rpc?id=${fnId}&method=${exportedFn}`
			: `/fusion/rpc?id=${fnId}&file=${encodeURIComponent(filePath)}&method=${exportedFn}`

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

/**
 * Execute a server function during development.
 */
export const useDevServerFnHandler = async (
	request: Request,
	filePath: string,
	targetMethod: string,
): Promise<Response> => {
	const execution = await tryAsync(() => request.json() as Promise<unknown[]>, {
		mapError: (cause): AppError => ({
			code: "INVALID_RPC_PAYLOAD",
			message: cause instanceof Error ? cause.message : "Invalid JSON request body.",
			status: 400,
			cause,
		}),
	})
		.andThen(
			(args): Result<unknown[], AppError> =>
				Array.isArray(args)
					? ok(args)
					: err({
						code: "INVALID_RPC_PAYLOAD",
						message: "RPC request body must be a JSON array of arguments.",
						status: 400,
					}),
		)
		.andThen((args) =>
			tryAsync(() => import(filePath) as Promise<ServerModule>, {
				mapError: (cause): AppError => ({
					code: "MODULE_IMPORT_FAILED",
					message: cause instanceof Error ? cause.message : String(cause),
					status: 500,
					cause,
				}),
			}).map((serverModule) => ({ serverModule, args })),
		)
		.andThen(({ serverModule, args }) => {
			const targetFunction = serverModule[targetMethod]

			if (typeof targetFunction !== "function") {
				return err<AppError>({
					code: "INVALID_SERVER_EXPORT",
					message: `Export '${targetMethod}' in ${filePath} is not an executable function.`,
					status: 500,
				})
			}

			return tryAsync(() => Promise.resolve(targetFunction(...args)), {
				mapError: (cause): AppError =>
					isAppError(cause)
						? cause
						: {
							code: "SERVER_FN_EXECUTION_ERROR",
							message: cause instanceof Error ? cause.message : String(cause),
							status: 500,
							cause,
						},
			})
		})

	return execution.match({
		Ok: (result) => Response.json({ result }, { status: 200 }),
		Err: (error) =>
			Response.json(
				{
					error: {
						...(error.code ? { code: error.code } : {}),
						message: error.message,
					},
				},
				{ status: error.status ?? 500 },
			),
	})
}

export interface GeneratedServerAssets {
	entryCode: string
	modules: Array<{ fileName: string; code: string }>
}

export const buildServerAssets = async (
	productionFunctions: Map<string, Map<string, FusionServerFunctionMetadata>>,
	templateFilePath: string,
	transpile: (fileName: string, code: string) => Promise<string> | string,
): Promise<GeneratedServerAssets> => {
	const headerLines: string[] = ["let serverFns = new Map()"]
	const modules: Array<{ fileName: string; code: string }> = []

	for (const [srcFilePath, fileFunctions] of productionFunctions) {
		const serverFnSource = readFileSync(srcFilePath, "utf-8")
		const moduleId = createHash("sha256")
			.update(srcFilePath)
			.digest("hex")
			.slice(0, 12)

		const moduleName = `serverModule_${moduleId}`
		const assetPath = `server-fn/${moduleId}.js`

		const transpiledCode = await transpile(srcFilePath, serverFnSource)
		modules.push({ fileName: assetPath, code: transpiledCode })

		headerLines.push(`import * as ${moduleName} from "./${assetPath}"`)
		for (const { id, method } of fileFunctions.values()) {
			headerLines.push(
				`serverFns.set(${JSON.stringify(id)}, ${moduleName}[${JSON.stringify(method)}])`,
			)
		}
	}

	const serverTemplate = readFileSync(templateFilePath, "utf-8")

	return {
		entryCode: `${headerLines.join("\n")}\n\n${serverTemplate}`,
		modules,
	}
}
