import { API } from "typescript/async"

let tsApi: API | undefined

export const useTsApi = (): API => (tsApi ??= new API())

export const closeTsApi = async (): Promise<void> => {
	if (tsApi) {
		await tsApi.close()
		tsApi = undefined
	}
}
