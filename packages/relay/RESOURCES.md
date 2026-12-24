# Component Breakdown

## Circular / Ring Buffers (RingBuffer History & Dead-Letter Queues)

### What relay uses: 
Fixed-capacity modulo indexing ((head + count) % capacity) to overwrite oldest entries in O(1) time without shifting arrays.

#### Where to go deeper:
- [`Wikipedia: Circular Buffer`](https://www.google.com/goto?url=CAESZQHEIkXX8Co0e7MKZCJMhfv0OcUwHXpqv-gqyfO9osPHc8bzaz6LF3O4_OTHfHxE56a77uDH7g7j6AxYj____8vIl1hhd9pPInBoKHfETjeGewJ1PtdHvkQwjgezTxIUVlAmZJqg) — Covers full/empty disambiguation strategies (count vs. read/write pointer gaps) and cache-locality trade-offs.
- [`X Disruptor Architecture Paper`](https://www.google.com/goto?url=CAESYgHEIkXXiSxgmy33sv5URdihFMgidADUfmJ2m4thfQo7YxPs3xBQ92H9crRSZu6TT6PsRT6PdM5NN8YlD9PObIU_GMdZB6GIABNG0v1z-QLKNwjCvof7i-nzzUyvupwRSXOT) — The famous high-frequency trading paper that popularized ring buffers + sequence numbers (seq IDs) for ultra-low-latency event processing.

## Log-Structured Event Streaming & Consumer Offsets (The Kafka Model)

### What relay uses: 
Monotonic sequence IDs (seq), consumer group cursors (offsets Map), and fromBeginning catch-up replay.

#### Where to go deeper:
- Jay Kreps - "The Log: What every software engineer should know about real-time data's unifying abstraction" — The foundational essay behind Apache Kafka explaining why an append-only sequence log + consumer offsets unifies pub/sub, state replication, and replay.
- [`Apache Kafka Documentation`](https://kafka.apache.org/44/design/design/): Design & Consumer Groups — Explains offset commits, consumer lag, and retention policies.

## Request / Reply & Wildcard Topic Routing (The NATS Model)
### What relay uses: 
Subject wildcards (order:*) and request() / respond() correlation with Promise.race timeouts.

#### Where to go deeper:
- [`NATS Documentation`](https://www.google.com/goto?url=CAESbQHEIkXXN_jcCYr4qmsuuO7yXnvLSIOelOqGaIt4MnyZykQ4GqKClGtw_DiPYin0IGFBke50mpUI0tZOMuDxjj6jOcmlO7YFqBWCmLz57nMZx1eCcbiEWfJRSTvwRAVT41_e22-0tTtsDksDtF0): Request-Reply & Subject-Based Messaging — Shows how lightweight subject trees, wildcard tokens (* vs >), and inbox correlation IDs power modern microservices.

## Async Iterators & Backpressure (for await...of Streams)
### What relay uses: 
async *stream() generators paired with a wake-up resolver and try / finally cleanup on break or AbortSignal.

#### Where to go deeper:
- [`MDN: Iteration Protocols & Async Generators`](https://www.google.com/goto?url=CAESjQEBxCJF11IYUj-3B1kGf-ZaBag4JOm3Dxp9EnfHl7ehEtsQk2souYyUyHHQj5nqgvAf7UvjQRpEYwL64WcpHhfBOc0qn-Eio8UBWa9F3tGrBO1dgziFJIE4q60ML8S7cOghKyzF7rqXP_rA11cQ1ein20ptocRAmyYV5a41c1NKlz_jqT9jcQ6sTTanTy8) — Explains how .return() is automatically invoked by the JS runtime when a consumer breaks out of a for await...of loop (which is why your finally block cleans up listeners automatically).
- Axel Rauschmayer (2ality): Asynchronous Iteration — Deep dive into push-to-pull async queue adapters (the exact pattern inside relay's stream()).

## TC39 Stage 3 Decorators (@On, @Respond, @Retry, @Debounce)
### What relay uses: 
Native ClassMethodDecoratorContext and context.addInitializer without legacy experimentalDecorators.

#### Where to go deeper:
- TC39 Decorators Proposal Spec — Explains addInitializer, method wrapping, and execution order when stacking multiple decorators (@On + @Retry).
- [`TypeScript 5.0 Release Notes`](https://www.google.com/goto?url=CAESkQEBxCJF18zD2G66obFTojlx3V77Hg47v6at5ubVBl1P2jMNyVxvXZYRguGyBZDVOgfg1M19pcdktf3rg82_RXGV4dSBWAOnL412Y2Z6xQ0fFEn0umLNQ0evDtWoUYPNsrUopVRqRGMsUeHHL0osnbu46leAiFQMqQW6azEzoc83sOMtq5UlF6bPeyt2hD-TNewe): Stage 3 Decorators — Practical guide to typing This, Args, and Return cleanly on Stage 3 method decorators.
- [`2ality: JavaScript Metaprogramming with Stage 3 Decorators `](https://www.google.com/goto?url=CAESSgHEIkXXmMicbeobPTETfB1VuKpSNEILoLWhsXn0c-LdEXQ9_XKJKEdE1UtbpPbw0LeXPgeWUVYlJITDOgjY0BGW0rvdI35VlJDh)