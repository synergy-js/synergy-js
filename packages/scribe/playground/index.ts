import {
	consoleTransport,
	Scribe,
} from "../src"


const scribe = new Scribe("Sandbox", [consoleTransport({timestamps: true, contextStyle: "bracket"})])

// One logger for your network layer, set to only show "warn" or worse:
const net = scribe.child("Network", "info")

net.info("Event #1: Initializing...", "I am an argument") // Ignored (because threshold is "warn")
net.warn("Event #2: Slow response")   // Printed & queued (matches "warn")
net.error("Event #3: Socket failed")  // Printed & flushed immediately