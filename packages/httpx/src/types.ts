import type { Codec } from "@synergy-js/codec"
import type { AppError, Result, ResultAsync } from "@synergy-js/verdict"

export interface HttpClientOptions<TResponse = unknown> extends Omit<RequestInit, "body"> {
	body?: Record<string, unknown> | BodyInit
	baseUrl?: string
	/** Query parameters appended safely via `URLSearchParams`. */
	params?: Record<string, string | number | boolean | undefined | null>
	/** Optional request timeout in milliseconds (combines safely with `signal` via `AbortSignal.any`). */
	timeoutMs?: number
	/** Optional `@synergy-js/codec` schema to validate & hydrate the response body at runtime. */
	codec?: Codec<TResponse, any>
}

export interface Interceptors {
	/** Modify outgoing request options (e.g., inject a fresh OAuth/JWT token). */
	request?: (options: HttpClientOptions) => HttpClientOptions | Promise<HttpClientOptions>
	/** Transform or unwrap a parsed response payload globally. */
	response?: <T>(response: Response, data: T) => T | Promise<T>
	/** Intercept non-2xx or network `AppError`s (e.g., refresh token & retry, or map error metadata). */
	error?: (
		error: AppError,
		response?: Response,
	) => AppError | Result<any, AppError> | ResultAsync<any, AppError> | Promise<AppError | Result<any, AppError>>
}

export const HttpStatusCodes = {
	OK: 200,
	CREATED: 201,
	ACCEPTED: 202,
	NO_CONTENT: 204,
	BAD_REQUEST: 400,
	UNAUTHORIZED: 401,
	FORBIDDEN: 403,
	NOT_FOUND: 404,
	CONFLICT: 409,
	UNPROCESSABLE_ENTITY: 422,
	TOO_MANY_REQUESTS: 429,
	INTERNAL_SERVER_ERROR: 500,
	BAD_GATEWAY: 502,
	SERVICE_UNAVAILABLE: 503,
	GATEWAY_TIMEOUT: 504,
} as const