const jsonError = (code, message, status = 500) =>
    Response.json({ error: { code, message } }, { status })

export const handleFusionRpc = async (req) => {
    const url = new URL(req.url)

    if (req.method !== "POST") {
        return jsonError("METHOD_NOT_ALLOWED", "RPC endpoint only accepts POST requests.", 405)
    }

    const id = url.searchParams.get("id")
    if (!id || !serverFns.has(id)) {
        return jsonError("RPC_NOT_FOUND", `RPC Route Not Found: ${id ?? "missing id"}`, 404)
    }

    let args
    try {
        args = await req.json()
    } catch {
        return jsonError("INVALID_RPC_PAYLOAD", "Request body must be valid JSON.", 400)
    }

    if (!Array.isArray(args)) {
        return jsonError("INVALID_RPC_PAYLOAD", "RPC arguments must be a JSON array.", 400)
    }

    try {
        const result = await serverFns.get(id)(...args)
        return Response.json({ result })
    } catch (err) {
        const isAppErr =
            typeof err === "object" &&
            err !== null &&
            typeof err.code === "string" &&
            typeof err.message === "string"

        if (isAppErr) {
            return jsonError(err.code, err.message, typeof err.status === "number" ? err.status : 500)
        }

        return jsonError(
            "SERVER_FN_EXECUTION_ERROR",
            err instanceof Error ? err.message : "Internal Server Error",
            500,
        )
    }
}

export default {
    async fetch(req, env, ctx) {
        const url = new URL(req.url)

        if (url.pathname === "/fusion/rpc" || url.pathname.startsWith("/fusion/rpc/")) {
            return handleFusionRpc(req)
        }

        // Delegate static assets to the host platform if available (e.g., Cloudflare Workers Assets)
        if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
            return env.ASSETS.fetch(req)
        }

        return new Response("Not Found", { status: 404 })
    },
}
