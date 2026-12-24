<div align="center">
<h1>SynergyJS</h1>
  <img src="./assets/logo.png" alt="SynergyJS Logo" />
  <p style="font-size: 18px">
    TypeScript libraries for building web applications with fine-grained reactivity, dependency injection, RPC, HTTP, validation, logging, and styling.
  </p>
</div>

## Packages

```text
synergy-js/
├── packages/
│   ├── env-guard/
│   ├── fusion/
│   ├── httpx/
│   ├── infusion/
│   ├── prism/
│   ├── relay/
│   ├── scribe/
│   └── verdict/
└── playgrounds/
    ├── nexus/
    ├── relay/
    ├── rsbuild/
    └── vite/
```

### `@synergy-js/env-guard` — `packages/env-guard`

Type-safe validation of `process.env` through a small, composable schema API. `createEnv` 
returns a proxied object that parses values on access, so invalid configuration fails fast with clear errors.

- `e.string()`, `e.number()`, `e.boolean()`, `e.enum()` and `e.array()` builders
- Immutable refinements with `.refine()`, `.default()`, `.optional()` and `.error()`
- Lazy validation by default, or `eager: true` to validate at creation
- `validateAll()` aggregates every missing/invalid variable into one `EnvValidationError`

### `@synergy-js/fusion` — `packages/fusion`

Build-time server-function support for full-stack apps, available as separate Rsbuild and Vite plugins (`@synergy-js/fusion/rsbuild`, `@synergy-js/fusion/vite`). It turns `*.server.ts` modules into callable RPC functions while keeping server code out of the client bundle.

- Loader that discovers exported server functions and generates a server entry
- Client-side calls proxied through the `/fusion/rpc` dev middleware
- Runtime presets for `bun`, `node`, `cloudflare-workers` and generic targets
- Depends on `@synergy-js/scribe` and `@synergy-js/verdict`

### `@synergy-js/httpx` — `packages/httpx`

A thin, typed wrapper around `fetch` that removes the repetitive parts of HTTP client code.

- Typed responses via generics (`httpClient.get<User>(url)`)
- HTTP status codes (404, 500, …) throw catchable `HttpError` instances with response context
- Per-instance request, response and error interceptors
- Automatic JSON serialization of object bodies and safe handling of empty (204) responses

### `@synergy-js/infusion` — `packages/infusion`

A lightweight, type-safe dependency injection container for TypeScript and JavaScript with no `reflect-metadata` requirement.

- `@Service()` class decorators and functional `inject()` resolution
- Hierarchical scopes: `Singleton`, `Request` and `Transient`
- Typed `InjectionToken<T>` with defaults and container overrides
- Class/value/factory providers, multi-providers and `onDestroy()` cleanup
- Circular-dependency detection and pluggable context resolvers (e.g. `AsyncLocalStorage`)

### `@synergy-js/lattice` — [lattice repo](https://github.com/synergy-js/lattice.git)

A fine-grained DOM JSX runtime and client-side router built on `@synergy-js/signals`. Components are setup functions that run once; DOM updates are driven by reactive effects rather than re-rendering.

- Automatic and development JSX runtimes with `mount()` and owner-aware disposal
- Reactive attribute/child handling, context, and control-flow components (`Show`, `For`, `Switch`, `Match`)
- Router with `Router`, `Outlet`, `A`, route loaders, params and location hooks
- Subpath exports: `.`, `./web`, `./router`, `./jsx-runtime`, `./jsx-dev-runtime`

### `@synergy-js/nexus` — `packages/nexus`

A small fetch-based RPC framework: declare routes with decorators on controller classes, bootstrap a server with an adapter, and call it from a typed client.

- `@Route`, `@Get`, `@Post`, `@Patch` and `@Delete` decorators with a route table
- Adapters for Node, Bun and Web-standard `fetch` handlers (`./adapters`)
- Interceptors and generated client via `createClient` (`./client`)
- Uses `@synergy-js/infusion` for service resolution

### `@synergy-js/prism` — `packages/prism`

Zero-overhead atomic CSS-in-JS engine built on constructable stylesheets (`CSSStyleSheet`), 
deterministic last-wins slot merging (`cx`), native CSS custom property tokens, and type-safe variant recipes.

- **Atomic Deduplication (`atomCache`)**: Each unique declaration (e.g. `background-color:red`) is inserted into the stylesheet once (`prism-0`, `prism-1`, ...) and reused across every component—keeping stylesheet size O(unique declarations) instead of O(components).
- **Constructable Stylesheets (`document.adoptedStyleSheets`)**: Rules are injected directly into a shared native `CSSStyleSheet` instance with zero `<style>` tag DOM mutations.
- **Deterministic Last-Wins Merging (`cx`)**: Tracks property slots (`prism-0 -> "background-color"`, `":hover|background-color"`, `"@media ...|padding"`) so later classes reliably override earlier ones regardless of CSSOM insertion order.
- **Zero-Runtime Design Tokens (`createTokens` & `createOverride`)**: Emits `:root` CSS variables (`--prism-*`) and scoped `.prism-theme-*` override classes so theme switching happens natively in CSS.
- **Type-Safe Variant Recipes (`createVariants`)**: CVA / Vanilla-Extract style recipes compiled directly into atomic classes with strict TypeScript inference.
- **Full `csstype` Autocomplete**: Supports hyphenated CSS properties, custom properties (`--*`), pseudo-selectors (`&:hover`, `&:focus-visible`, etc.), and nested `@media` / at-rules.

### `@synergy-js/scribe` — `packages/scribe`
A structured logger with named child contexts and pluggable transports.

- `trace`/`debug`/`info`/`warn`/`error` levels and `Scribe.child()` context scopes
- Console, file and remote-storage transports, plus level filtering with `withFilter`
- Color helpers and live-line output utilities
- Typed `LogPayload` / `LogTransport` interfaces for custom transports


### `@synergy-js/relay` — `packages/relay`

Zero-dependency async event bus, stream engine, and plugin hook runner—combining Kafka-style replayable sequence offsets, NATS-style request/reply RPC, native `for await...of` async streams, and TC39 Stage 3 decorators in ~250 lines of TypeScript.

- **Wildcard Pub/Sub & Plugin Hooks**: Subscribe to exact events (`"order:created"`), wildcard namespaces (`"order:*"`, `"*"`), or batch-register plugin lifecycles with `onMany()`.
- **Parallel & Sequential Execution**: Dispatch handlers concurrently with `emit()` or strictly in registration order with `emitSerial()` for middleware and compiler passes.
- **Kafka-Style Consumer Groups & Replay**: Bounded `RingBuffer` history with automatic consumer offset tracking (`{ group, fromBeginning }`) so late or restarted workers catch up without duplicate processing.
- **Native `for await...of` Async Streams**: Consume live and replayed events with natural `if`, `try/catch`, and `break` control flow—replacing RxJS operator chains.
- **NATS-Style Request / Reply RPC**: Send typed requests over the bus with `request()` and handle them via `respond()` or `@Respond()` with built-in timeouts.
- **Dead-Letter Queue (`$dead-letter`)**: Handler failures never crash emitters; errors are isolated, emitted on `"$dead-letter"`, and stored for inspection or re-driving via `retryDeadLetters()`.
- **Stage 3 Method Decorators**: Declarative `@On`, `@Respond`, `@Retry`, and `@Debounce` class method decorators out of the box.s

### `@synergy-js/verdict` — `packages/verdict`

Rust-inspired `Ok`/`Err` result handling with batteries included for resilient async code.

- `trySync`/`tryAsync` with a structured `AppError` (`code`, `message`, `status`, `context`, `cause`)
- Built-in retries with exponential backoff, jitter and `AbortSignal` cancellation
- Sync and async pipelines (`pipeSync`, `pipeAsync`, `ResultAsync`), tuple-preserving `result.all`
- Escape hatches: `toTuple()`, `toNullable()`, `filter()` and other ergonomic helpers

## Contributing
1. Fork or branch from `main`.
2. Ensure tests and builds pass for affected packages.
3. Follow [Conventional Commits](https://conventionalcommits.org) (`feat(nexus): ...`, `fix(verdict): ...`).
4. For further details, please see [Contributions](./CONTRIBUTING.md)

## Code of Conduct
Please review the [code of conduct](./CODE_OF_CONDUCT.md)


## Acknowledgements
[Rsbuild](https://rsbuild.rs/)

[Rslib](https://rslib.rs/)

[Rstest](https://rstest.rs/)

[NestJs](https://nestjs.com/)

[Angular](https://angular.dev)