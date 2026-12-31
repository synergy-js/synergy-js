import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { loadConfig } from "@rsbuild/core"
import type { NexusConfig } from "../types.ts"
export { createConfig } from "./config-api.ts"

export interface ResolvedNexusConfig {
	readonly serverEntry: string
	readonly clientEntry?: string
}

export const loadNexusConfig = async (cwd = process.cwd()): Promise<ResolvedNexusConfig> => {
	const configPath = resolve(cwd, "nexus.config.ts")
	if (!existsSync(configPath)) {
		throw new Error(`[Nexus] Missing nexus.config.ts in ${cwd}`)
	}

	const { content } = await loadConfig({ cwd, path: configPath })
	const user = content as NexusConfig

	if (!user.serverEntry) {
		throw new Error(`[Nexus] "serverEntry" is required in nexus.config.ts`)
	}

	return {
		serverEntry: resolve(cwd, user.serverEntry),
		clientEntry: user.clientEntry ? resolve(cwd, user.clientEntry) : undefined,
	}
}
