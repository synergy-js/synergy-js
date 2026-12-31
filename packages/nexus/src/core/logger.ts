import { Scribe, consoleTransport } from "@synergy-js/scribe"

const scribe = new Scribe([consoleTransport()], "info", "Nexus", "", true)

export const serverLogger: Scribe = scribe.child("Server")
export const routerLogger: Scribe = scribe.child("Router")
export const bootstrapLogger: Scribe = scribe.child("Bootstrap")