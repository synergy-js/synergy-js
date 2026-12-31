/**
 * Generic utility class and functions that enforces strict type safety on response bodies and
 * automatically handles HTTP errors, which standard fetch does not do by default.
 *
 * ### Step-by-Step Breakdown
 * - Custom Error Handling: Native fetch only rejects a promise during network failures.
 * Extending the Error class ensures that HTTP codes like 404 or 500 throw catchable exceptions
 * containing response context.
 *
 * - Response Generics (<TResponse>): Passing a generic parameter allows TypeScript to
 * seamlessly cast response.json() into your expected data contract without manually typing as `MyDataType` everywhere
 *
 * - Body Serialization: The wrapper checks if the request body is a standard JavaScript object and stringifies
 * it automatically, eliminating repetitive JSON.stringify(data) calls.
 *
 * - Fallback for Empty Responses: Added logic to handle status code 204 No Content to prevent
 * the wrapper from crashing when running .json() on an empty body.
 *
 * - Per instance `request` `response` and `error` interceptors. By using `this.request`, JavaScript
 * explicitly binds the network execution to whichever specific variable you created.
 * When you instantiate two separate clients, they don't share memory, variables, or configs
 *
 *  ### Benefits
 * - `Proper Type Interception`: Designing your interceptors to allow asynchronous adjustments
 * (Promise<IHttpClientOptions>) means your client can seamlessly handle complex workflows
 * like waiting to refresh an expired OAuth security token before sending a request.
 *
 * - `Use of URLSearchParams`: Safely appending parameters and conditionally handling
 * existing query markers (? vs &) shows you really thought through real-world API routing.
 *
 * - `Resilient URL Cleanup`: Your regex line baseUrl.replace(/\/+$/, "") is a lifesaver. It completely
 * eliminates accidental triple-slashes (https://api.com), which is one of the most common
 * configuration bugs in frontend apps.
 *
 * - `Smart Content-Type Management`: Automatically assigning "application/json" for objects, but knowing
 * to completely strip or ignore it for FormData or empty GET requests, is excellent.
 * Many developers mess this up, causing file uploads or text bodies to break.
 * @module HttpX
 */


/**
 * Many backends wrap their real data inside an envelope payload like { success: true, statusCode: 200, data: { username: "Alice" }}.
 *
 * With a response interceptor, you can strip away the boilerplate wrapper globally
 *
 * @example
 * ```ts
 * httpClient.interceptors.response = (response, serverPayload: any) => {
 *   console.log("Response arrived from server!")
 *
 *   // If the server payload contains an envelope, unwrap it right here
 *   if (serverPayload && serverPayload.data !== undefined) {
 *     return serverPayload.data // Now the component only gets { username: "Alice" }
 *   }
 *
 *   return serverPayload
 * }
 * ```
 */

/**
 * Each instance of `HttpClient` gets its own isolated set of interceptors.
 * This is achieved by explicitly calling `this.request` instead of a global `http` function
 *```
 *                   ┌───────────────────────┐
 *                   │  HttpClient           │
 *                   └───────────┬───────────┘
 *                               │
 *              ┌────────────────┴────────────────┐
 *              ▼                                 ▼
 *    [ Instance 1: mainApi ]           [ Instance 2: cmsApi ]
 *   ┌───────────────────────┐         ┌───────────────────────┐
 *   │ https://mainApi.com   │         │ https://cmsApi.com    │
 *   ├───────────────────────┤         ├───────────────────────┤
 *   │ Interceptor:          │         │ Interceptor:          │
 *   │ • Injects JWT Token   │         │ • Unwraps payload data│
 *   └───────────────────────┘         └───────────────────────┘
 *```
 * @example
 * ```ts
 * // Instantiating isolated objects
 * export const mainApi = new HttpClient("https://mainApi.com")
 * export const cmsApi = new HttpClient("https://cmsApi.com")
 *
 * // Adding an interceptor ONLY modifies the "mainApi" object box
 * mainApi.interceptors.request = (options) => { ... }
 *
 * // Under the hood:
 * mainApi.get('/users') // "this" points to mainApi -> runs token interceptor
 * cmsApi.get('/posts')  // "this" points to cmsApi  -> interceptor is completely undefined/skipped
 * ```
 */

/**
 * @example Append Auth token to default headers
 * ```ts
 * export const mainApi = new HttpClient('https://mycompany.com')
 * mainApi.interceptors.request = (options) => {
 *   options.headers = { ...options.headers, Authorization: `Bearer ${localStorage.getItem('token')}` }
 *   return options
 * }
 * ```
 */


import {
	Err,
	Ok,
	ResultAsync,
	err,
	isAppError,
	ok,
	tryAsync,
	type AppError,
	type Result,
} from "@synergy-js/verdict"
import {_buildSignal, _buildUrl, _mergeHeaders, _parseResponseBody, _statusHelpHint} from "./_utils.ts"
import type { HttpClientOptions, Interceptors } from "./types.ts"

export class HttpClient {
	private readonly baseUrl: string
	private readonly defaultOptions: HttpClientOptions
	public interceptors: Interceptors = {}

	constructor(baseUrl: string, defaultOptions: HttpClientOptions = {}) {
		this.baseUrl = baseUrl
		this.defaultOptions = defaultOptions
	}

	public request<TResponse = unknown>(
		path: string,
		options: HttpClientOptions<TResponse> = {},
	): ResultAsync<TResponse, AppError> {
		const execute = async (): Promise<Result<TResponse, AppError>> => {
			let mergedOptions: HttpClientOptions = {
				...this.defaultOptions,
				...options,
				headers: _mergeHeaders(this.defaultOptions.headers, options.headers),
				baseUrl: options.baseUrl ?? this.baseUrl,
			}

			if (this.interceptors.request) {
				const intercepted = await tryAsync(
					async () => this.interceptors.request!(mergedOptions),
					"HTTP_REQUEST_INTERCEPTOR_ERROR",
				)
				if (intercepted.isErr()) {
					return intercepted as unknown as Result<TResponse, AppError>
				}
				mergedOptions = intercepted.value
			}

			const { body, baseUrl, params, timeoutMs, codec, signal, ...customConfig } = mergedOptions
			const method = (customConfig.method ?? "GET").toUpperCase()
			const finalUrl = _buildUrl(baseUrl, path, params)
			const headers = new Headers(customConfig.headers as Record<string, string>)

			let serializedBody: BodyInit | undefined
			if (body !== undefined && body !== null) {
				const isPlainObject =
					typeof body === "object" && Object.getPrototypeOf(body) === Object.prototype
				serializedBody = isPlainObject ? JSON.stringify(body) : (body as BodyInit)

				if (isPlainObject && !headers.has("Content-Type")) {
					headers.set("Content-Type", "application/json")
				}
			} else {
				headers.delete("Content-Type")
			}

			const handleFailure = async (
				baseErr: AppError,
				response?: Response,
			): Promise<Result<TResponse, AppError>> => {
				if (!this.interceptors.error) return err(baseErr)

				const handled = await tryAsync(
					async () => this.interceptors.error!(baseErr, response),
					"HTTP_ERROR_INTERCEPTOR_ERROR",
				)
				if (handled.isErr()) return handled as unknown as Result<TResponse, AppError>

				const outcome = handled.value
				if (outcome instanceof ResultAsync) {
					return outcome.promise
				}
				if (outcome instanceof Ok || outcome instanceof Err) {
					return outcome
				}
				if (isAppError(outcome)) {
					return err(outcome)
				}
				return err(baseErr)
			}

			const fetchRes = await tryAsync(
				() =>
					fetch(finalUrl, {
						...customConfig,
						method,
						headers,
						signal: _buildSignal(signal, timeoutMs),
						...(serializedBody !== undefined && { body: serializedBody }),
					}),
				"HTTP_NETWORK_ERROR",
			)

			if (fetchRes.isErr()) {
				const isTimeout = fetchRes.error.cause instanceof Error && fetchRes.error.cause.name === "TimeoutError"

				return handleFailure({
					code: isTimeout ? "HTTP_TIMEOUT_ERROR" : "HTTP_NETWORK_ERROR",
					message: isTimeout
						? `${method} ${finalUrl} timed out after ${timeoutMs}ms`
						: `Network request failed for ${method} ${finalUrl}`,
					context: { method, url: finalUrl, ...(timeoutMs !== undefined && { timeoutMs }) },
					cause: fetchRes.error.cause,
					help: isTimeout
						? "increase `timeoutMs` or check upstream service latency"
						: "verify network connectivity, DNS resolution, and target host availability",
				})
			}

			const response = fetchRes.value

			if (!response.ok) {
				const errorBody = await tryAsync(() => _parseResponseBody(response)).unwrapOr(undefined)
				const nestedError =
					typeof errorBody === "object" &&
					errorBody !== null &&
					"error" in errorBody &&
					typeof (errorBody as { error: unknown }).error === "object" &&
					(errorBody as { error: unknown }).error !== null
						? ((errorBody as { error: Record<string, unknown> }).error)
						: undefined

				const serverMsg =
					typeof errorBody === "object" &&
					errorBody !== null &&
					"message" in errorBody &&
					typeof (errorBody as { message: unknown }).message === "string"
						? (errorBody as { message: string }).message
						: typeof nestedError?.message === "string"
							? nestedError.message
							: typeof errorBody === "object" &&
							errorBody !== null &&
							"error" in errorBody &&
							typeof (errorBody as { error: unknown }).error === "string"
								? (errorBody as { error: string }).error
								: response.statusText || "HTTP request failed"

				return handleFailure(
					{
						code: `HTTP_${response.status}`,
						message: `${method} ${finalUrl} failed (${response.status}): ${serverMsg}`,
						status: response.status,
						context: {
							method,
							url: finalUrl,
							status: response.status,
							...(errorBody !== undefined && { body: errorBody }),
						},
						help: _statusHelpHint(response.status),
					},
					response,
				)
			}

			const parsedRes = await tryAsync(
				() => _parseResponseBody(response),
				"HTTP_PARSE_ERROR",
			)

			if (parsedRes.isErr()) {
				return handleFailure(
					{
						code: "HTTP_PARSE_ERROR",
						message: `Failed to parse response body from ${method} ${finalUrl}`,
						status: response.status,
						context: { method, url: finalUrl, status: response.status },
						cause: parsedRes.error.cause,
						help: "ensure the server returned valid JSON matching its Content-Type header",
					},
					response,
				)
			}

			let data = parsedRes.value as TResponse

			if (this.interceptors.response) {
				const interceptedRes = await tryAsync(
					async () => this.interceptors.response!(response, data),
					"HTTP_RESPONSE_INTERCEPTOR_ERROR",
				)
				if (interceptedRes.isErr()) {
					return handleFailure(interceptedRes.error, response)
				}
				data = interceptedRes.value
			}

			if (codec) {
				const decoded = codec.decode(data)
				if (decoded.isErr()) {
					return handleFailure(
						{
							...decoded.error,
							code: "HTTP_SCHEMA_ERROR",
							status: response.status,
							context: {
								method,
								url: finalUrl,
								...decoded.error.context,
							},
						},
						response,
					)
				}
				data = decoded.value as TResponse
			}

			return ok(data)
		}

		return new ResultAsync(execute())
	}

	public get = <T = unknown>(
		path: string,
		config?: HttpClientOptions<T>,
	): ResultAsync<T, AppError> => this.request<T>(path, { ...config, method: "GET" })

	public post = <T = unknown>(
		path: string,
		body?: HttpClientOptions["body"],
		config?: HttpClientOptions<T>,
	): ResultAsync<T, AppError> => this.request<T>(path, { ...config, method: "POST", body })

	public put = <T = unknown>(
		path: string,
		body?: HttpClientOptions["body"],
		config?: HttpClientOptions<T>,
	): ResultAsync<T, AppError> => this.request<T>(path, { ...config, method: "PUT", body })

	public patch = <T = unknown>(
		path: string,
		body?: HttpClientOptions["body"],
		config?: HttpClientOptions<T>,
	): ResultAsync<T, AppError> => this.request<T>(path, { ...config, method: "PATCH", body })

	public delete = <T = unknown>(
		path: string,
		config?: HttpClientOptions<T>,
	): ResultAsync<T, AppError> => this.request<T>(path, { ...config, method: "DELETE" })
}


export {type HttpClientOptions, type Interceptors, HttpStatusCodes } from "./types.ts"