import { codes, type ColorFormatter, type ColorKey, ESC, RESET } from "./types.ts"

const createFormatter = (currentCodes: readonly number[] = []): ColorFormatter => {
	const targetFn = (text: string | number): string => {
		if (currentCodes.length === 0) return String(text)
		return `${ESC}${currentCodes.join(";")}m${text}${RESET}`
	}

	return new Proxy(targetFn, {
		get(target, prop: string) {
			if (prop in codes) {
				return createFormatter([...currentCodes, codes[prop as ColorKey]])
			}
			return Reflect.get(target, prop)
		},
	}) as unknown as ColorFormatter
}

export const colors: ColorFormatter = createFormatter()
