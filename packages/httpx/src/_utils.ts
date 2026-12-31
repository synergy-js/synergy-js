
export const _buildUrl = (
	baseUrl: string | undefined,
	path: string,
	params?: Record<string, string | number | boolean | undefined | null>,
): string => {
	let finalUrl = baseUrl
		? `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`
		: path

	if (params) {
		const searchParams = new URLSearchParams()
		for (const [key, val] of Object.entries(params)) {
			if (val !== undefined && val !== null) {
				searchParams.append(key, String(val))
			}
		}
		const queryString = searchParams.toString()
		if (queryString) {
			finalUrl += (finalUrl.includes("?") ? "&" : "?") + queryString
		}
	}

	return finalUrl
}

export const _buildSignal = (signal?: AbortSignal | null, timeoutMs?: number): AbortSignal | undefined => {
	if (timeoutMs === undefined) {
		return signal ?? undefined
	}
	const timeoutSignal = AbortSignal.timeout(timeoutMs)
	return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
}

export const _parseResponseBody = async (response: Response): Promise<unknown> => {
	if (response.status === 204 || response.status === 205) {
		return undefined
	}
	const contentType = response.headers.get("content-type") ?? ""
	if (contentType.includes("application/json")) {
		const text = await response.text()
		return text.length > 0 ? JSON.parse(text) : undefined
	}
	if (contentType.includes("text/")) {
		return response.text()
	}
	return undefined
}

export const _mergeHeaders = (base?: HeadersInit, override?: HeadersInit): Record<string, string> => {
	const merged = new Headers(base)
	if (override) {
		new Headers(override).forEach((value, key) => {
			merged.set(key, value)
		})
	}
	return Object.fromEntries(merged.entries())
}

export const _statusHelpHint = (status: number): string | undefined => {
	switch (status) {
		case 400:
			return "check request payload syntax, headers, and query parameters"
		case 401:
			return "verify authentication credentials or refresh the expired bearer token"
		case 403:
			return "confirm the authenticated identity has permission for this resource"
		case 404:
			return "verify the endpoint path and resource identifier exist"
		case 429:
			return "back off and retry after the rate-limit window resets"
		case 502:
		case 503:
		case 504:
			return "upstream service is temporarily unavailable; retry with exponential backoff"
		default:
			return status >= 500 ? "inspect upstream server logs for an internal failure" : undefined
	}
}
