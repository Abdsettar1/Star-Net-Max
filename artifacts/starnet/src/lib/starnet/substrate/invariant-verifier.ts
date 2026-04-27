import { logger } from "../core"
/**
 * StarNet Substrate - Formal Verification & Invariant Checking
 *
 * Continuously verify that system invariants hold.
 * Any violation triggers alerts and corrective action.
 */

import type { Entity } from "./entity"
import { entityStore } from "./entity-store"

// ═══════════════════════════════════════════════════════════════
// INVARIANT DEFINITIONS
// ═══════════════════════════════════════════════════════════════

export interface Invariant {
  id: string
  name: string
  description: string
  check: (context: InvariantContext) => Promise<InvariantResult>
  severity: "critical" | "high" | "medium" | "low"
  autoFix?: (context: InvariantContext) => Promise<boolean>
}

export interface InvariantContext {
  entity?: Entity
  entities?: Entity[]
  timestamp: number
}

export interface InvariantResult {
  holds: boolean
  message: string
  evidence?: Record<string, unknown>
}

export interface InvariantViolation {
  invariantId: string
  timestamp: number
  entityId?: string
  message: string
  severity: string
  autoFixed: boolean
}

// ═══════════════════════════════════════════════════════════════
// BUILT-IN INVARIANTS
// ═══════════════════════════════════════════════════════════════

const CORE_INVARIANTS: Invariant[] = [
  {
    id: "inv_001",
    name: "No Eternal Entities",
    description: "All entities must have finite TTL",
    severity: "critical",
    check: async (ctx) => {
      if (!ctx.entity) return { holds: true, message: "No entity provided" }

      if (ctx.entity.temporal.ttl === Number.POSITIVE_INFINITY || ctx.entity.temporal.ttl > 365 * 24 * 60 * 60 * 1000) {
        return {
          holds: false,
          message: `Entity has excessive TTL: ${ctx.entity.temporal.ttl}`,
          evidence: { ttl: ctx.entity.temporal.ttl },
        }
      }

      return { holds: true, message: "TTL is within bounds" }
    },
    autoFix: async (ctx) => {
      if (!ctx.entity) return false
      ctx.entity.temporal.ttl = Math.min(ctx.entity.temporal.ttl, 365 * 24 * 60 * 60 * 1000)
      await entityStore.put(ctx.entity)
      return true
    },
  },
  {
    id: "inv_002",
    name: "No Eternal Capabilities",
    description: "All capabilities must expire or decay",
    severity: "critical",
    check: async (ctx) => {
      if (!ctx.entity) return { holds: true, message: "No entity provided" }

      for (const [capId, cap] of ctx.entity.capabilities.capabilities) {
        if (cap.expiresAt === null && cap.decayRate === 0) {
          return {
            holds: false,
            message: `Capability ${capId} has no expiration and no decay`,
            evidence: { capabilityId: capId },
          }
        }
      }

      return { holds: true, message: "All capabilities have expiration or decay" }
    },
    autoFix: async (ctx) => {
      if (!ctx.entity) return false

      for (const [capId, cap] of ctx.entity.capabilities.capabilities) {
        if (cap.expiresAt === null && cap.decayRate === 0) {
          // Add default decay rate
          cap.decayRate = 0.01
          logger.log("INFO", "InvariantVerifier", "Auto-fixed capability:", [capId, "added decay rate"])
        }
      }

      await entityStore.put(ctx.entity)
      return true
    },
  },
  {
    id: "inv_003",
    name: "Terminated Entities Must Have Timestamp",
    description: "Terminated entities must have terminatedAt timestamp",
    severity: "high",
    check: async (ctx) => {
      if (!ctx.entity) return { holds: true, message: "No entity provided" }

      if (ctx.entity.lifecycle.state === "terminated" && !ctx.entity.lifecycle.terminatedAt) {
        return {
          holds: false,
          message: "Terminated entity missing terminatedAt timestamp",
        }
      }

      return { holds: true, message: "Lifecycle state is consistent" }
    },
    autoFix: async (ctx) => {
      if (!ctx.entity) return false
      if (ctx.entity.lifecycle.state === "terminated") {
        ctx.entity.lifecycle.terminatedAt = Date.now()
        await entityStore.put(ctx.entity)
        return true
      }
      return false
    },
  },
  {
    id: "inv_004",
    name: "Capability Strength Must Be Valid",
    description: "All capability strengths must be between 0 and 1",
    severity: "high",
    check: async (ctx) => {
      if (!ctx.entity) return { holds: true, message: "No entity provided" }

      for (const [capId, cap] of ctx.entity.capabilities.capabilities) {
        if (cap.strength < 0 || cap.strength > 1) {
          return {
            holds: false,
            message: `Capability ${capId} has invalid strength: ${cap.strength}`,
            evidence: { capabilityId: capId, strength: cap.strength },
          }
        }
      }

      return { holds: true, message: "All capability strengths are valid" }
    },
    autoFix: async (ctx) => {
      if (!ctx.entity) return false

      for (const [capId, cap] of ctx.entity.capabilities.capabilities) {
        if (cap.strength < 0 || cap.strength > 1) {
          cap.strength = Math.max(0, Math.min(1, cap.strength))
          logger.log("INFO", "InvariantVerifier", "Auto-fixed capability strength:", capId)
        }
      }

      await entityStore.put(ctx.entity)
      return true
    },
  },
  {
    id: "inv_005",
    name: "Relationship Strength Must Be Valid",
    description: "All relationship strengths must be between 0 and 1",
    severity: "medium",
    check: async (ctx) => {
      if (!ctx.entity) return { holds: true, message: "No entity provided" }

      for (const rel of ctx.entity.metadata.relationships) {
        if (rel.strength < 0 || rel.strength > 1) {
          return {
            holds: false,
            message: `Relationship to ${rel.targetId} has invalid strength: ${rel.strength}`,
            evidence: { targetId: rel.targetId, strength: rel.strength },
          }
        }
      }

      return { holds: true, message: "All relationship strengths are valid" }
    },
    autoFix: async (ctx) => {
      if (!ctx.entity) return false

      for (const rel of ctx.entity.metadata.relationships) {
        if (rel.strength < 0 || rel.strength > 1) {
          rel.strength = Math.max(0, Math.min(1, rel.strength))
          logger.log("INFO", "InvariantVerifier", "Auto-fixed relationship strength:", rel.targetId.substring(0, 16))
        }
      }

      await entityStore.put(ctx.entity)
      return true
    },
  },
]

// ═══════════════════════════════════════════════════════════════
// INVARIANT VERIFIER ENGINE
// ═══════════════════════════════════════════════════════════════

export class InvariantVerifierEngine {
  private invariants = new Map<string, Invariant>()
  private violations: InvariantViolation[] = []
  private verificationInterval: NodeJS.Timeout | null = null

  constructor() {
    // Register core invariants
    for (const inv of CORE_INVARIANTS) {
      this.invariants.set(inv.id, inv)
    }
  }

  /**
   * Start continuous verification
   */
  start(intervalMs = 30000): void {
    if (this.verificationInterval) return

    logger.log("INFO", "InvariantVerifier", "Starting continuous verification...")

    this.verificationInterval = setInterval(async () => {
      await this.verifyAll()
    }, intervalMs)
  }

  /**
   * Stop continuous verification
   */
  stop(): void {
    if (this.verificationInterval) {
      clearInterval(this.verificationInterval)
      this.verificationInterval = null
      logger.log("INFO", "InvariantVerifier", "Stopped continuous verification")
    }
  }

  /**
   * Register a custom invariant
   */
  registerInvariant(invariant: Invariant): void {
    this.invariants.set(invariant.id, invariant)
    logger.log("INFO", "InvariantVerifier", "Registered custom invariant:", invariant.name)
  }

  /**
   * Verify all invariants for an entity
   */
  async verifyEntity(entity: Entity): Promise<InvariantViolation[]> {
    const violations: InvariantViolation[] = []
    const ctx: InvariantContext = { entity, timestamp: Date.now() }

    for (const [invId, invariant] of this.invariants) {
      try {
        const result = await invariant.check(ctx)

        if (!result.holds) {
          let autoFixed = false

          // Attempt auto-fix if available
          if (invariant.autoFix) {
            autoFixed = await invariant.autoFix(ctx)
          }

          const violation: InvariantViolation = {
            invariantId: invId,
            timestamp: ctx.timestamp,
            entityId: entity.id,
            message: result.message,
            severity: invariant.severity,
            autoFixed,
          }

          violations.push(violation)
          this.violations.push(violation)

          if (!autoFixed) {
            logger.log(
              "WARN",
              "InvariantVerifier",
              `VIOLATION (${invariant.severity}): ${invariant.name} - ${result.message}`,
            )
          } else {
            logger.log("INFO", "InvariantVerifier", "VIOLATION AUTO-FIXED:", invariant.name)
          }
        }
      } catch (error) {
        logger.log("ERROR", "InvariantVerifier", "Error checking invariant:", [invId, error])
      }
    }

    return violations
  }

  /**
   * Verify all entities
   */
  async verifyAll(): Promise<InvariantViolation[]> {
    const entities = entityStore.getAllFromCache()
    const allViolations: InvariantViolation[] = []

    for (const entity of entities) {
      const violations = await this.verifyEntity(entity)
      allViolations.push(...violations)
    }

    if (allViolations.length > 0) {
      const criticalCount = allViolations.filter((v) => v.severity === "critical").length
      logger.log(
        "INFO",
        "InvariantVerifier",
        `Verification complete: ${allViolations.length} violations found (${criticalCount} critical)`,
      )
    }

    return allViolations
  }

  /**
   * Get violation history
   */
  getViolations(options: { severity?: string; entityId?: string; limit?: number } = {}): InvariantViolation[] {
    let filtered = [...this.violations]

    if (options.severity) {
      filtered = filtered.filter((v) => v.severity === options.severity)
    }

    if (options.entityId) {
      filtered = filtered.filter((v) => v.entityId === options.entityId)
    }

    if (options.limit) {
      filtered = filtered.slice(-options.limit)
    }

    return filtered
  }

  /**
   * Clear violation history
   */
  clearViolations(): void {
    this.violations = []
  }

  /**
   * Get statistics
   */
  getStats(): {
    registeredInvariants: number
    totalViolations: number
    criticalViolations: number
    autoFixedViolations: number
  } {
    return {
      registeredInvariants: this.invariants.size,
      totalViolations: this.violations.length,
      criticalViolations: this.violations.filter((v) => v.severity === "critical").length,
      autoFixedViolations: this.violations.filter((v) => v.autoFixed).length,
    }
  }
}

export const invariantVerifier = new InvariantVerifierEngine()
