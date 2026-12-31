#!/usr/bin/env node
import { createCommander } from "@synergy-js/commander"
import { loadNexusConfig } from "./config.ts"
import { initRsbuild } from "./init-rsbuild.ts"

await createCommander("nexus")
	.version("0.1.0")
	.command({
		name: "dev",
		description: "Compile and watch the Nexus server (and optional client)",
		options: {},
		async action() {
			const config = await loadNexusConfig()
			await initRsbuild({ ...config}, true)
		},
	})
	.command({
		name: "build",
		description: "Build the Nexus server (and optional client)",
		options: {},
		async action() {
			const config = await loadNexusConfig()
			await initRsbuild({ ...config}, false)
		},
	}).parse()
