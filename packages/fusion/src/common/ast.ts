import { type Node, SyntaxKind } from "typescript/ast"
import {
	isCallExpression,
	isClassDeclaration,
	isExportAssignment,
	isExportDeclaration,
	isFunctionDeclaration,
	isIdentifier,
	isNamedExports,
	isNoSubstitutionTemplateLiteral,
	isStringLiteral,
	isVariableStatement,
} from "typescript/ast/is"
import { useTsApi } from "./ts-api.ts"
import {DEFAULT_RPC_ROUTE, type FusionServerFunctionMetadata} from "./types.ts"

export const parseFns = async (
	fileName: string,
	code: string,
): Promise<{ exportedFns: string[] }> => {
	const exportedFns: string[] = []
		await using sourceFile = await useTsApi().createSourceFile(fileName, code)

	for (const stmt of sourceFile.sourceFile.statements) {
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

		const modifiers = "modifiers" in stmt && Array.isArray(stmt.modifiers)
			? stmt.modifiers
			: []

		if (!modifiers.some((m) => m.kind === SyntaxKind.ExportKeyword)) {
			continue
		}

		if (modifiers.some((m) => m.kind === SyntaxKind.DefaultKeyword)) {
			exportedFns.push("default")
			continue
		}

		if ((isFunctionDeclaration(stmt) || isClassDeclaration(stmt)) && stmt.name && isIdentifier(stmt.name)) {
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

	return { exportedFns }
}

export const parseServerFunctionStubs = async (
	sourcePath: string,
	code: string
): Promise<FusionServerFunctionMetadata[]> => {
	const functions: FusionServerFunctionMetadata[] = []
		await using sourceFile = await useTsApi().createSourceFile(sourcePath, code)
	const routePrefix = `${DEFAULT_RPC_ROUTE}?`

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
				if (urlString.startsWith(routePrefix)) {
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
