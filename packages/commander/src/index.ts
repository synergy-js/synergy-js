import {formatError, tryAsync, trySync} from "@synergy-js/verdict"
import {consoleTransport, Scribe} from "@synergy-js/scribe"
import { parseArgs } from "node:util"
import type {
	CommandDefinition,
	InferOptions,
	OptionConfig,
	OptionsSchema,
} from "./types.ts"

export type {
	CommandDefinition,
	InferOptions,
	InferOptionValue,
	OptionConfig,
	OptionsSchema,
} from "./types.ts"

const logger = new Scribe([consoleTransport], "info", "Commander")

export class Commander<TGlobal extends OptionsSchema = Record<never, never>> {
	private readonly commands = new Map<string, CommandDefinition<any>>()
	private ver = "0.0.0"
	private readonly binName: string
	private readonly globalOptions: TGlobal

	constructor(binName: string, globalOptions: TGlobal) {
		this.binName = binName
		this.globalOptions = globalOptions
	}

	version(v: string): this {
		this.ver = v
		return this
	}

	command<TOpts extends OptionsSchema = Record<never, never>>(def: CommandDefinition<TOpts, TGlobal>,): this {
		this.commands.set(def.name, def)
		return this
	}

	printHelp(cmd?: CommandDefinition<any>): void {
		if (cmd) {
			const lines = [
				`Usage: ${this.binName} ${cmd.usage ?? cmd.name} [options]`,
				"",
				cmd.description,
			]
			const allOpts = { ...this.globalOptions, ...cmd.options }
			const entries = Object.entries(allOpts) as Array<[string, OptionConfig]>

			if (entries.length > 0) {
				lines.push("", "Options:")
				for (const [long, cfg] of entries) {
					const flag = cfg.short ? `-${cfg.short}, --${long}` : `    --${long}`
					lines.push(`  ${flag.padEnd(22)} ${cfg.description ?? ""}`)
				}
			}
			logger.info(lines.join("\n"))
			return
		}

		const lines = [`Usage: ${this.binName} <command> [options]`, "", "Commands:"]

		for (const c of this.commands.values()) {
			lines.push(`  ${(c.usage ?? c.name).padEnd(22)} ${c.description}`)
		}

		lines.push("", "Global Options:")
		lines.push(`  ${"-h, --help".padEnd(22)} Show help`)
		lines.push(`  ${"-v, --version".padEnd(22)} Show version`)

		for (const [long, cfg] of Object.entries(this.globalOptions) as Array<[string, OptionConfig]>) {
			const flag = cfg.short ? `-${cfg.short}, --${long}` : `    --${long}`
			lines.push(`  ${flag.padEnd(22)} ${cfg.description ?? ""}`)
		}

		logger.info(lines.join("\n"))
	}

	async parse(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
		const baseOptions: OptionsSchema = {
			help: { type: "boolean", short: "h", default: false },
			version: { type: "boolean", short: "v", default: false },
			...this.globalOptions,
		}

		const pre = parseArgs({
			args: [...argv],
			allowPositionals: true,
			strict: false,
			options: baseOptions,
		})

		const cmdName = pre.positionals[0]
		const cmd = cmdName ? this.commands.get(cmdName) : undefined

		if (pre.values.version) {
			logger.info(this.ver)
			return
		}

		if (!cmd || pre.values.help) {
			this.printHelp(cmd)
			return
		}

		const parsed = trySync(() =>
			parseArgs({
				args: [...argv],
				allowPositionals: true,
				strict: true,
				options: {
					...baseOptions,
					...cmd.options,
				},
			}),
		)

		if (parsed.isErr()) {
			logger.error(`Error: ${parsed.error.message}\n`)
			this.printHelp(cmd)
			process.exitCode = 1
			return
		}
		const action = await tryAsync(async () => {
			await cmd.action({
				args: parsed.value.positionals.slice(1),
				options: parsed.value.values as InferOptions<TGlobal & OptionsSchema>,
			})
		}).unwrap()

		if(action.isErr()) {
			formatError(action)
		}
	}
}

export const createCommander = <TGlobal extends OptionsSchema = Record<never, never>>(
	binName: string,
	globalOptions: TGlobal = {} as TGlobal,
): Commander<TGlobal> => new Commander<TGlobal>(binName, globalOptions)
