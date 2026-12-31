import {Scribe} from "@synergy-js/scribe"
import {describe, expect, it, spyOn, mock} from "bun:test"
import {createCommander} from "../src"

describe("Commander", () => {
	it("prints the correct version", async () => {
		const logSpy = spyOn(Scribe.prototype, "info").mockImplementation(() => {
		})

		const cmd = createCommander("ncli").version("0.0.0")
		await cmd.parse(["--version"])

		expect(logSpy).toHaveBeenCalledWith("0.0.0")
		logSpy.mockRestore()
	})

	it("prints binName in help output", async () => {
		const infoSpy = spyOn(Scribe.prototype, "info").mockImplementation(() => {
		})
		const cmd = createCommander("ncli").command({
			name: "build",
			description: "Build project",
			options: {},
			action: () => {
			},
		})

		await cmd.parse(["--help"])

      expect(String(infoSpy.mock.calls[0]?.[0])).toContain("Usage: ncli <command>")
		infoSpy.mockRestore()
	})

	it("runs the matched command with parsed args and options", async () => {
		const runDev = mock(() => {
		})
		const cmd = createCommander("ncli", {
			port: {type: "string", short: "p", default: "3000"},
		}).command({
			name: "dev",
			description: "Start dev server",
			options: {watch: {type: "boolean", short: "w", default: false}},
			action: runDev,
		})

		await cmd.parse(["-p", "8080", "dev", "src/app.ts", "--watch"])

		expect(runDev).toHaveBeenCalledWith({
			args: ["src/app.ts"],
			options: expect.objectContaining({port: "8080", watch: true}),
		})
	})
})