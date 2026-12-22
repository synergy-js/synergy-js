import {EventEngine} from "../src"

const pluginBus = new EventEngine()

// Register multiple lifecycle hooks at once and get one teardown handle:
const teardown = pluginBus.onMany({
	"build:start": async () => console.log("1. Preparing build..."),
	"build:transform": [
		async (code: string) => console.log("2a. Running pass 1"),
		async (code: string) => console.log("2b. Running pass 2"),
	],
})

const sourceCode = `<div>Hi</div>`

// Run sequentially in exact order (like Tapable / UnJS callHook):
await pluginBus.emitSerial("build:transform", sourceCode)

// Or run concurrently (like Tapable parallel / UnJS callHookParallel):
await pluginBus.emit("build:start")

// Unload plugin cleanly:
teardown()