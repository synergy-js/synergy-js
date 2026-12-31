import { err, trySync, type AppError, type Result } from "@synergy-js/verdict"

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const isValidUrl = (val: string): boolean =>
	trySync(() => {
		new URL(val)
		return true
	}).unwrapOr(false)

export const escapeJsonStr = (str: string): string => {
	const len = str.length
	for (let i = 0; i < len; i++) {
		const code = str.charCodeAt(i)
		if (code < 32 || code === 34 || code === 92 || code >= 0xd800) {
			return JSON.stringify(str)
		}
	}
	return `"${str}"`
}

const hasBuffer = typeof Buffer !== "undefined"

export const b64Encode = (bytes: Uint8Array): string => {
	if (hasBuffer) {
		return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")
	}
	let bin = ""
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
	}
	return btoa(bin)
}

export const b64Decode = (str: string): Uint8Array => {
	if (hasBuffer) {
		const buf = Buffer.from(str, "base64")
		return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
	}
	const bin = atob(str)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
}

export const fail = (path: string, message: string): Result<never, AppError> =>
	err({
		code: "DECODE_ERROR",
		message: `Invalid value at "${path || "root"}": ${message}`,
		context: {
			path,
			issues: [{ path: path ? path.split(".") : [], message }],
		},
		help: `ensure "${path || "root"}" matches the expected schema type`,
	})
