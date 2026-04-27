/**
 * StarNet Substrate - Unified Entity Model
 *
 * Every component in StarNet is an Entity.
 * No exceptions. No special cases.
 *
 * Principle: Minimal rules, Maximal emergent power
 */

import { cryptoEngine } from "../core"

// ═══════════════════════════════════════════════════════════════
// ENTITY LIFECYCLE
// ═══════════════════════════════════════════════════════════════

export type EntityLifecycleState =
  | "birth" // Just created, not yet active
  | "active" // Operational and available
  | "aging" // Approaching decay threshold
  | "decaying" // In decay process
  | "terminated" // Ceased to exist
  | "transformed" // Evolved into different entity

export interface EntityLifecycle {
  state: EntityLifecycleState
  createdAt: number
  activatedAt: number
  ttl: number // Time to live in milliseconds
  decayStartedAt?: number
  terminatedAt?: number
  transformedInto?: string // Entity ID it transformed into
}

// ═══════════════════════════════════════════════════════════════
// ENTITY CAPABILITIES
// ═══════════════════════════════════════════════════════════════

export interface Capability {
  id: string
  type: string // e.g., "message.send", "storage.write", "network.relay"
  grantedAt: number
  expiresAt: number | null // null = never expires (rare)
  context: string[] // Contextual restrictions
  strength: number // 0.0 to 1.0 - capability effectiveness
  canDelegate: boolean
  decayRate: number // How fast capability weakens over time
}

export interface CapabilitySet {
  capabilities: Map<string, Capability>
  inherited: string[] // Entity IDs we inherit capabilities from
}

// ═══════════════════════════════════════════════════════════════
// TEMPORAL RULES
// ═══════════════════════════════════════════════════════════════

export interface TemporalRules {
  ttl: number // Base time to live
  renewalPolicy: "manual" | "automatic" | "impossible"
  decayThreshold: number // Percentage of TTL after which decay starts (0.0 - 1.0)
  decayFunction: "linear" | "exponential" | "step"
  canRenew: boolean
  maxRenewals: number
  renewalCost: number // Flow cost to renew
}

// ═══════════════════════════════════════════════════════════════
// ENTITY CORE
// ═══════════════════════════════════════════════════════════════

export interface Entity {
  // Identity - Content-derived cryptographic ID
  id: string
  type: string // e.g., "message", "identity", "site", "rule"
  version: number

  // Lifecycle
  lifecycle: EntityLifecycle
  temporal: TemporalRules

  // Capabilities
  capabilities: CapabilitySet

  // Content
  data: unknown

  // Cryptographic proof
  contentHash: string
  signature: string
  creatorId: string

  // Metadata
  metadata: EntityMetadata
}

export interface EntityMetadata {
  tags: string[]
  relationships: EntityRelationship[]
  valueScore: number // SVP score
  reputationImpact: number
}

export interface EntityRelationship {
  targetId: string
  type: "parent" | "child" | "reference" | "dependency" | "transform"
  strength: number // 0.0 to 1.0
  createdAt: number
}

// ═══════════════════════════════════════════════════════════════
// SERIALIZATION
// ═══════════════════════════════════════════════════════════════

export interface SerializedEntity {
  canonical: string // Deterministic serialization for hashing
  compact: string // Minimal representation for transmission
  full: string // Complete entity with all data
}

// ═══════════════════════════════════════════════════════════════
// ENTITY BUILDER
// ═══════════════════════════════════════════════════════════════

export class EntityBuilder {
  private entity: Partial<Entity> = {}

  constructor(type: string) {
    this.entity.type = type
    this.entity.version = 1
    this.entity.metadata = {
      tags: [],
      relationships: [],
      valueScore: 100,
      reputationImpact: 0,
    }
  }

  withData(data: unknown): this {
    this.entity.data = data
    return this
  }

  withTTL(ttl: number): this {
    if (!this.entity.temporal) {
      this.entity.temporal = {
        ttl,
        renewalPolicy: "manual",
        decayThreshold: 0.8,
        decayFunction: "linear",
        canRenew: true,
        maxRenewals: 5,
        renewalCost: 0,
      }
    } else {
      this.entity.temporal.ttl = ttl
    }
    return this
  }

  withTemporalRules(rules: Partial<TemporalRules>): this {
    this.entity.temporal = {
      ...this.entity.temporal!,
      ...rules,
    } as TemporalRules
    return this
  }

  withCapability(cap: Capability): this {
    if (!this.entity.capabilities) {
      this.entity.capabilities = {
        capabilities: new Map(),
        inherited: [],
      }
    }
    this.entity.capabilities.capabilities.set(cap.id, cap)
    return this
  }

  withRelationship(rel: EntityRelationship): this {
    this.entity.metadata!.relationships.push(rel)
    return this
  }

  withTags(...tags: string[]): this {
    this.entity.metadata!.tags.push(...tags)
    return this
  }

  async build(creatorId: string): Promise<Entity> {
    const now = Date.now()

    // Generate content hash
    const canonical = this.serialize()
    const contentHash = await cryptoEngine.hash(canonical)

    // Generate entity ID (content-derived)
    const entityId = await cryptoEngine.hash(`${contentHash}:${creatorId}:${now}`)

    // Initialize lifecycle
    const lifecycle: EntityLifecycle = {
      state: "birth",
      createdAt: now,
      activatedAt: 0,
      ttl: this.entity.temporal?.ttl || 86400000, // Default 24h
    }

    // Initialize capabilities if not set
    if (!this.entity.capabilities) {
      this.entity.capabilities = {
        capabilities: new Map(),
        inherited: [],
      }
    }

    // Build complete entity
    const entity: Entity = {
      id: entityId,
      type: this.entity.type!,
      version: this.entity.version!,
      lifecycle,
      temporal: this.entity.temporal || {
        ttl: 86400000,
        renewalPolicy: "manual",
        decayThreshold: 0.8,
        decayFunction: "linear",
        canRenew: true,
        maxRenewals: 5,
        renewalCost: 0,
      },
      capabilities: this.entity.capabilities,
      data: this.entity.data,
      contentHash,
      signature: "", // Will be signed separately
      creatorId,
      metadata: this.entity.metadata!,
    }

    return entity
  }

  private serialize(): string {
    // Deterministic serialization
    return JSON.stringify(this.entity, (key, value) => {
      if (value instanceof Map) {
        return Array.from(value.entries())
      }
      return value
    })
  }
}

// ═══════════════════════════════════════════════════════════════
// ENTITY INVARIANTS
// ═══════════════════════════════════════════════════════════════

export class EntityInvariants {
  /**
   * Verify all entity invariants hold true
   */
  static verify(entity: Entity): { valid: boolean; violations: string[] } {
    const violations: string[] = []

    // INVARIANT: Entity must have valid ID
    if (!entity.id || entity.id.length === 0) {
      violations.push("Entity ID is required")
    }

    // INVARIANT: Entity must have type
    if (!entity.type || entity.type.length === 0) {
      violations.push("Entity type is required")
    }

    // INVARIANT: TTL must be positive
    if (entity.temporal.ttl <= 0) {
      violations.push("Entity TTL must be positive")
    }

    // INVARIANT: Lifecycle state must be valid
    const validStates: EntityLifecycleState[] = ["birth", "active", "aging", "decaying", "terminated", "transformed"]
    if (!validStates.includes(entity.lifecycle.state)) {
      violations.push(`Invalid lifecycle state: ${entity.lifecycle.state}`)
    }

    // INVARIANT: Created time must be in the past
    if (entity.lifecycle.createdAt > Date.now()) {
      violations.push("Entity creation time cannot be in the future")
    }

    // INVARIANT: Decay threshold must be between 0 and 1
    if (entity.temporal.decayThreshold < 0 || entity.temporal.decayThreshold > 1) {
      violations.push("Decay threshold must be between 0 and 1")
    }

    // INVARIANT: Terminated entities cannot be active
    if (entity.lifecycle.state === "terminated" || entity.lifecycle.state === "active") {
      violations.push("Terminated entity cannot be in active state")
    }

    // INVARIANT: All capabilities must have valid expiration
    for (const [capId, cap] of Array.from(entity.capabilities.capabilities)) {
      if (cap.expiresAt !== null && cap.expiresAt < cap.grantedAt) {
        violations.push(`Capability ${capId} expires before it was granted`)
      }

      if (cap.strength < 0 || cap.strength > 1) {
        violations.push(`Capability ${capId} strength must be between 0 and 1`)
      }
    }

    // INVARIANT: Relationships must have valid strength
    for (const rel of entity.metadata.relationships) {
      if (rel.strength < 0 || rel.strength > 1) {
        violations.push(`Relationship to ${rel.targetId} has invalid strength`)
      }
    }

    return {
      valid: violations.length === 0,
      violations,
    }
  }

  /**
   * Verify temporal invariants
   */
  static verifyTemporal(entity: Entity, currentTime: number): { valid: boolean; violations: string[] } {
    const violations: string[] = []

    const age = currentTime - entity.lifecycle.createdAt
    const remainingLife = entity.temporal.ttl - age

    // INVARIANT: Entity in aging state must be past decay threshold
    if (entity.lifecycle.state === "aging") {
      const decayPoint = entity.temporal.ttl * entity.temporal.decayThreshold
      if (age < decayPoint) {
        violations.push("Entity in aging state before reaching decay threshold")
      }
    }

    // INVARIANT: Entity in decaying state must be past TTL
    if (entity.lifecycle.state === "decaying" && remainingLife > 0) {
      violations.push("Entity in decaying state before TTL expired")
    }

    // INVARIANT: Terminated entity must have termination time
    if (entity.lifecycle.state === "terminated" && !entity.lifecycle.terminatedAt) {
      violations.push("Terminated entity missing termination timestamp")
    }

    // INVARIANT: Expired capabilities must not be active
    for (const [capId, cap] of Array.from(entity.capabilities.capabilities)) {
      if (cap.expiresAt !== null && cap.expiresAt < currentTime) {
        if (cap.strength > 0) {
          violations.push(`Expired capability ${capId} still has strength`)
        }
      }
    }

    return {
      valid: violations.length === 0,
      violations,
    }
  }
}
