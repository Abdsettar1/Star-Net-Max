/**
 * StarNet Substrate
 *
 * The foundational layer upon which all StarNet components are built.
 *
 * Principles:
 * - Everything is an Entity (no exceptions)
 * - Capabilities, not permissions (temporary, context-bound, decaying)
 * - Time is fundamental (all entities age and decay)
 * - Deterministic serialization (content-derived IDs)
 * - Robustness over features (what endures is chosen)
 */

export * from "./entity"
export * from "./lifecycle-engine"
export * from "./capability-engine"
export * from "./serialization"
export * from "./entity-store"
export * from "./substrate-engine"
export * from "./adapters"
export * from "./semantic-graph"
export * from "./capability-propagation"
export * from "./temporal-compression"
export * from "./invariant-verifier"
export * from "./anomaly-detection"

export { EntityBuilder, EntityInvariants } from "./entity"
export { lifecycleEngine } from "./lifecycle-engine"
export { capabilityEngine } from "./capability-engine"
export { EntitySerializer } from "./serialization"
export { entityStore } from "./entity-store"
export { substrateEngine } from "./substrate-engine"
export { adapters } from "./adapters"

export { semanticGraph } from "./semantic-graph"
export { capabilityPropagation } from "./capability-propagation"
export { temporalCompression } from "./temporal-compression"
export { invariantVerifier } from "./invariant-verifier"
export { anomalyDetection } from "./anomaly-detection"
