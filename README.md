<div align="center">
  <img src="./assets/banner.svg" alt="Synergy Ecosystem" width="100%" />

  <p>
    <a href="#packages">Packages</a> •
    <a href="#philosophy">Philosophy</a> •
    <a href="#getting-started">Getting Started</a>
  </p>
</div>

---

## Packages

Every package in **SynergyJS** is designed to work standalone or together seamlessly.

| Icon | Package | Description | Version |
| :---: | :--- | :--- | :---: |
| <img src="./packages/nexus/logo.svg" width="28" height="28" alt="nexus" /> | [`@synergy-js/nexus`](./packages/nexus) | Decorator-driven HTTP framework inspired by Angular & NestJS | `0.1.0` |
| <img src="./packages/fusion/logo.svg" width="28" height="28" alt="gusion" /> | [`@synergy-js/fusion`](./packages/fusion) | Rsbuild & Vite plugin that strips `.server.ts` Node code without dual-passing | `0.1.0` |
| <img src="./packages/infusion/logo.svg" width="28" height="28" alt="infusion" /> | [`@synergy-js/infusion`](./packages/infusion) | Hierarchical dependency injection container inspired by Angular DI | `0.1.0` |
| <img src="./packages/verdict/logo.svg" width="28" height="28" alt="verdict" /> | [`@synergy-js/verdict`](./packages/verdict) | Typed, zero-throw `Result<T, E>` error handling and exhaustive pattern matching | `0.1.0` |
| <img src="./packages/codec/logo.svg" width="28" height="28" alt="codec" /> | [`@synergy-js/codec`](./packages/codec) | Serde-inspired bidirectional serialization and schema transformation | `0.1.0` |
| <img src="./packages/httpx/logo.svg" width="28" height="28" alt="httpx" /> | [`@synergy-js/httpx`](./packages/httpx) | Typed HTTP client with functional interceptor pipelines | `0.1.0` |
| <img src="./packages/env-guard/logo.svg" width="28" height="28" alt="env-guard" /> | [`@synergy-js/env-guard`](./packages/env-guard) | Lightweight, type-safe environment variable validation | `0.1.0` |
| <img src="./packages/prism/logo.svg" width="28" height="28" alt="prism" /> | [`@synergy-js/prism`](./packages/prism) | Zero-runtime / typed CSS-in-JS styling engine | `0.1.0` |
| <img src="./packages/relay/logo.svg" width="28" height="28" alt="relay" /> | [`@synergy-js/relay`](./packages/relay) | Reactive Kafka messaging powered by RxJS streams | `0.1.0` |

---

## Philosophy

* **Modular by default:** Adopt single utilities like`verdict` or `env-guard` in any existing codebase without buying into the full framework.
* **Explicit boundaries:** Clear separation between client and server (`.server.ts`), typed error channels (`Ok` / `Err`), and hierarchical DI scopes.
* **End-to-end type safety:** Shared schemas (`@synergy/codec`) flow cleanly from HTTP endpoints (`@synergy/nexus`) to typed clients (`@synergy/httpx`).

## Getting Started

```bash
# Install individual primitives
npm install @synergy/verdict @synergy/env-guard

# Or scaffold a full-stack Nexus + Fusion service
npm install @synergy/nexus @synergy/infusion @synergy/fusion
```

## License

MIT
