/**
 * Zod-grade validation rules + transforms (trim, lowercase, email, url, uuid, pattern, int, positive, coerce, enum, refine):
 * All JIT-compiled into flat V8/JSC functions with zero recursive method-chaining bloat.
 *
 * Standard Schema v1 (~standard) out of the box:
 *
 * Plugs directly into Hono, tRPC, TanStack Form/Router
 *
 * Bidirectional JSON + DataView Binary (toBinary / fromBinary):
 *
 * One schema validates incoming requests,
 * returns `@synergy-js/verdict Result<T, AppError>`, and encodes compact binary payloads for WebSockets or `@synergy-js/relay`
 *
 * @module Codec
 * */

export * from "./types.ts"
export * from "./schema.ts"
export * from "./compiler.ts"
export { compileBinary } from "./binary.ts"
