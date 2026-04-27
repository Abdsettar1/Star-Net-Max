# Substrate

Foundational entity layer. Everything in StarNet is an Entity.

## Principles
- Everything is an Entity (no exceptions).
- Capabilities, not permissions: temporary, context-bound, decaying.
- Time is fundamental: all entities age and decay.
- Deterministic serialization: content-derived IDs.
- Robustness over features: what endures is chosen.

## Files
- `entity.ts` — `Entity` base + `EntityBuilder` + `EntityInvariants` (structural validators).
- `entity-store.ts` — `entityStore` singleton. CRUD over the in-memory entity graph.
- `lifecycle-engine.ts` — `lifecycleEngine`. Birth → mature → decay → archive transitions, age scoring.
- `capability-engine.ts` — `capabilityEngine`. Grants, revokes, and time-decays capabilities (cap-tokens).
- `capability-propagation.ts` — `capabilityPropagation`. Chained delegation across entities.
- `serialization.ts` — `EntitySerializer`. Deterministic canonical JSON for content-addressed IDs.
- `substrate-engine.ts` — `substrateEngine` orchestrator. The single front door used by the rest of the app.
- `semantic-graph.ts` — `semanticGraph`. Typed relations between entities; supports topological queries.
- `temporal-compression.ts` — `temporalCompression`. Snapshots + delta-merge for old entity history.
- `invariant-verifier.ts` — `invariantVerifier`. Runs structural + semantic checks; surfaces violations.
- `anomaly-detection.ts` — `anomalyDetection`. Flags out-of-distribution entity behaviour.
- `testing.ts` — test fixtures + builders for the substrate suite.
- `adapters/` — bridges from legacy domain types (identity, message, app, ...) into substrate entities.

## Public surface
Re-exported via `@/lib/starnet/substrate`.
