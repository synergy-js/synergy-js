import { Parser } from "acorn"
import { tsPlugin } from "@sveltejs/acorn-typescript"
import { walk } from "zimmerframe"
import type { Node, Pattern } from "estree"
import { DEFAULT_RPC_ROUTE, type FusionServerFunctionMetadata } from "./types.ts"

const TsParser = Parser.extend(tsPlugin())

const parseAst = (code: string): Node =>
	TsParser.parse(code, {
		ecmaVersion: "latest",
		sourceType: "module",
		locations: true,
	}) as unknown as Node

const collectPatternNames = (pattern: Pattern | null | undefined, out: string[]): void => {
	if (!pattern) return
	if (pattern.type === "Identifier") {
		out.push(pattern.name)
	}
	else if (pattern.type === "ObjectPattern") {
		for (const prop of pattern.properties) {
			collectPatternNames(prop.type === "Property" ? prop.value : prop.argument, out)
		}
	}
	else if (pattern.type === "ArrayPattern") {
		for (const el of pattern.elements) {
			collectPatternNames(el, out)
		}
	}
	else if (pattern.type === "AssignmentPattern") {
		collectPatternNames(pattern.left, out)
	}
	else if (pattern.type === "RestElement") {
		collectPatternNames(pattern.argument, out)
	}
}

export const parseFns = (
	_fileName: string,
	code: string,
): { exportedFns: string[] } => {
	const exportedFns: string[] = []
	const ast = parseAst(code)

	if (ast.type !== "Program") return { exportedFns }

	for (const stmt of ast.body) {
		if (stmt.type === "ExportDefaultDeclaration") {
			exportedFns.push("default")
			continue
		}

		if (stmt.type === "ExportNamedDeclaration") {
			// Skip `export type { ... }`
			if ((stmt as { exportKind?: string }).exportKind === "type") continue

			if (stmt.declaration) {
				const decl = stmt.declaration
				if ((decl.type === "FunctionDeclaration" || decl.type === "ClassDeclaration") && decl.id) {
					exportedFns.push(decl.id.name)
				} else if (decl.type === "VariableDeclaration") {
					for (const d of decl.declarations) {
						collectPatternNames(d.id, exportedFns)
					}
				}
			}

			for (const spec of stmt.specifiers) {
				if ((spec as { exportKind?: string }).exportKind === "type") continue
				if (spec.exported.type === "Identifier") {
					exportedFns.push(spec.exported.name)
				}
			}
		}
	}

	return { exportedFns }
}

export const parseServerFunctionStubs = (
	sourcePath: string,
	code: string,
): FusionServerFunctionMetadata[] => {
	const functions: FusionServerFunctionMetadata[] = []
	const routePrefix = `${DEFAULT_RPC_ROUTE}?`
	const ast = parseAst(code)

	walk(ast, null, {
		CallExpression(node, { next }) {
			if (node.callee.type === "Identifier" && node.callee.name === "fetch") {
				const firstArg = node.arguments[0]
				let urlString: string | undefined

				if (firstArg?.type === "Literal" && typeof firstArg.value === "string") {
					urlString = firstArg.value
				} else if (
					firstArg?.type === "TemplateLiteral" &&
					firstArg.expressions.length === 0 &&
					firstArg.quasis[0]
				) {
					urlString = firstArg.quasis[0].value.cooked ?? firstArg.quasis[0].value.raw
				}

				if (urlString?.startsWith(routePrefix)) {
					const params = new URL(urlString, "http://localhost").searchParams
					const id = params.get("id")
					const method = params.get("method")
					if (id && method) {
						functions.push({ id, method, sourcePath })
					}
				}
			}
			next()
		},
	})

	return functions
}
