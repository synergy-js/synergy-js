import { createRpcHandler } from "@synergy-js/fusion"
import { Server, serveStatic } from "@synergy-js/srvr"

const app = new Server()
app.post("/fusion/rpc", createRpcHandler("./dist/fusion-manifest.json"))
app.get("/*", serveStatic("./dist"))

Bun.serve({ port: 8010, fetch: app.fetch })
console.log(`Server running on http://localhost:8010`)
