import { createServer } from "node:http"
import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { dirname, extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const PUBLIC_DIR = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 3000)
const HOST = process.env.HOST ?? "0.0.0.0"

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".wasm": "application/wasm",
}

const sendJson = (res, payload, status = 200) => {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
    })
    res.end(body)
}

const sendError = (res, code, message, status = 500) =>
    sendJson(res, { error: { code, message } }, status)

const readJsonBody = async (req) => {
    const chunks = []
    for await (const chunk of req) {
        chunks.push(chunk)
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf-8"))
}

const serveFile = async (res, filePath) => {
    const contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream"
    const fileStat = await stat(filePath)

    res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": fileStat.size,
    })
    createReadStream(filePath).pipe(res)
}

const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
    const pathname = url.pathname

    // --- 1. RPC Gateway ---
    if (pathname === "/fusion/rpc" || pathname.startsWith("/fusion/rpc/")) {
        if (req.method !== "POST") {
            return sendError(res, "METHOD_NOT_ALLOWED", "RPC endpoint only accepts POST requests.", 405)
        }

        const id = url.searchParams.get("id")
        if (!id || !serverFns.has(id)) {
            return sendError(res, "RPC_NOT_FOUND", `RPC Route Not Found: ${id ?? "missing id"}`, 404)
        }

        let args
        try {
            args = await readJsonBody(req)
        } catch {
            return sendError(res, "INVALID_RPC_PAYLOAD", "Request body must be valid JSON.", 400)
        }

        if (!Array.isArray(args)) {
            return sendError(res, "INVALID_RPC_PAYLOAD", "RPC arguments must be a JSON array.", 400)
        }

        try {
            const result = await serverFns.get(id)(...args)
            return sendJson(res, { result }, 200)
        } catch (err) {
            const isAppErr =
                typeof err === "object" &&
                err !== null &&
                typeof err.code === "string" &&
                typeof err.message === "string"

            if (isAppErr) {
                return sendError(
                    res,
                    err.code,
                    err.message,
                    typeof err.status === "number" ? err.status : 500,
                )
            }

            return sendError(
                res,
                "SERVER_FN_EXECUTION_ERROR",
                err instanceof Error ? err.message : "Internal Server Error",
                500,
            )
        }
    }

    // --- 2. Block Direct Access to Server Bundle Files ---
    if (pathname === "/index.js" || pathname.startsWith("/server-fn/")) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
        res.end("Not Found")
        return
    }

    // --- 3. Safe Static File Serving ---
    const requestedPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "")
    const resolvedPath = resolve(PUBLIC_DIR, requestedPath)

    if (resolvedPath !== PUBLIC_DIR && !resolvedPath.startsWith(PUBLIC_DIR + sep)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" })
        res.end("Forbidden")
        return
    }

    try {
        const info = await stat(resolvedPath)
        if (info.isFile()) {
            return await serveFile(res, resolvedPath)
        }
    } catch {
        // Fall through to SPA index.html
    }

    // --- 4. SPA Fallback ---
    try {
        return await serveFile(res, resolve(PUBLIC_DIR, "index.html"))
    } catch {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
        res.end("Not Found")
    }
})

server.listen(PORT, HOST, () => {
    console.log(`[Fusion] Server listening on http://${HOST}:${PORT}`)
})
