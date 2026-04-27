import { logger } from "../core"
/**
 * StarNet Substrate - Anomaly Detection & Self-Healing
 *
 * Detects unusual patterns and automatically corrects issues.
 * The system heals itself without human intervention.
 */

import type { Entity, EntityRelationship } from "./entity"
import { entityStore } from "./entity-store"
import { lifecycleEngine } from "./lifecycle-engine"
import { capabilityEngine } from "./capability-engine"

// ═══════════════════════════════════════════════════════════════
// ANOMALY TYPES
// ═══════════════════════════════════════════════════════════════

export interface Anomaly {
  id: string
  type: AnomalyType
  detectedAt: number
  entityId?: string
  severity: "critical" | "high" | "medium" | "low"
  description: string
  evidence: Record<string, unknown>
  healingAction?: string
  healed: boolean
}

export enum AnomalyType {
  CAPABILITY_EXPLOSION = "capability_explosion",
  RELATIONSHIP_LOOP = "relationship_loop",
  ZOMBIE_ENTITY = "zombie_entity",
  RAPID_DECAY = "rapid_decay",
  CAPABILITY_LEAK = "capability_leak",
  TEMPORAL_ANOMALY = "temporal_anomaly",
}

// ═══════════════════════════════════════════════════════════════
// DETECTION ENGINE
// ═══════════════════════════════════════════════════════════════

export class AnomalyDetectionEngine {
  private detectedAnomalies: Anomaly[] = []
  private detectionInterval: NodeJS.Timeout | null = null
  private baselineMetrics = new Map<string, number>()

  /**
   * Start anomaly detection
   */
  start(intervalMs = 15000): void {
    if (this.detectionInterval) return

    logger.log("INFO", "AnomalyDetection", "Starting anomaly detection...")

    // Establish baseline
    this.establishBaseline()

    this.detectionInterval = setInterval(async () => {
      await this.detectAnomalies()
    }, intervalMs)
  }

  /**
   * Stop anomaly detection
   */
  stop(): void {
    if (this.detectionInterval) {
      clearInterval(this.detectionInterval)
      this.detectionInterval = null
      logger.log("INFO", "AnomalyDetection", "Stopped anomaly detection")
    }
  }

  /**
   * Establish baseline metrics
   */
  private establishBaseline(): void {
    const entities = entityStore.getAllFromCache()

    let totalCapabilities = 0
    let totalRelationships = 0

    for (const entity of entities) {
      totalCapabilities += entity.capabilities.capabilities.size
      totalRelationships += entity.metadata.relationships.length
    }

    const entityCount = entities.length || 1

    this.baselineMetrics.set("avgCapabilities", totalCapabilities / entityCount)
    this.baselineMetrics.set("avgRelationships", totalRelationships / entityCount)

    logger.log("INFO", "AnomalyDetection", "Baseline established:", Object.fromEntries(this.baselineMetrics))
  }

  /**
   * Detect all types of anomalies
   */
  private async detectAnomalies(): Promise<void> {
    const entities = entityStore.getAllFromCache()

    for (const entity of entities) {
      await this.detectCapabilityExplosion(entity)
      await this.detectRelationshipLoop(entity)
      await this.detectZombieEntity(entity)
      await this.detectRapidDecay(entity)
      await this.detectCapabilityLeak(entity)
      await this.detectTemporalAnomaly(entity)
    }

    // Trigger healing for detected anomalies
    await this.healAnomalies()
  }

  /**
   * Detect: Entity has excessive capabilities
   */
  private async detectCapabilityExplosion(entity: Entity): Promise<void> {
    const capCount = entity.capabilities.capabilities.size
    const avgCaps = this.baselineMetrics.get("avgCapabilities") || 5

    if (capCount > avgCaps * 5) {
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.CAPABILITY_EXPLOSION,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "high",
        description: `Entity has ${capCount} capabilities (avg: ${avgCaps.toFixed(1)})`,
        evidence: { capabilityCount: capCount, average: avgCaps },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
      logger.log("WARN", "AnomalyDetection", "ANOMALY DETECTED:", anomaly.description)
    }
  }

  /**
   * Detect: Circular relationship loop
   */
  private async detectRelationshipLoop(entity: Entity): Promise<void> {
    const visited = new Set<string>()
    const recStack = new Set<string>()

    const hasLoop = async (entityId: string): Promise<boolean> => {
      visited.add(entityId)
      recStack.add(entityId)

      const currentEntity = await entityStore.get(entityId)
      if (!currentEntity) return false

      for (const rel of currentEntity.metadata.relationships) {
        if (!visited.has(rel.targetId)) {
          if (await hasLoop(rel.targetId)) return true
        } else if (recStack.has(rel.targetId)) {
          return true // Loop detected
        }
      }

      recStack.delete(entityId)
      return false
    }

    if (await hasLoop(entity.id)) {
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.RELATIONSHIP_LOOP,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "medium",
        description: "Circular relationship loop detected",
        evidence: { startEntityId: entity.id },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
      logger.log("WARN", "AnomalyDetection", "ANOMALY DETECTED:", anomaly.description)
    }
  }

  /**
   * Detect: Entity should be terminated but still active
   */
  private async detectZombieEntity(entity: Entity): Promise<void> {
    const age = Date.now() - entity.lifecycle.createdAt
    const shouldBeTerminated = age > entity.temporal.ttl * 1.2 // 20% grace period

    if (shouldBeTerminated && entity.lifecycle.state !== "terminated") {
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.ZOMBIE_ENTITY,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "high",
        description: "Entity survived past TTL expiration",
        evidence: { age, ttl: entity.temporal.ttl },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
      logger.log("WARN", "AnomalyDetection", "ANOMALY DETECTED:", anomaly.description)
    }
  }

  /**
   * Detect: Entity decaying faster than expected
   */
  private async detectRapidDecay(entity: Entity): Promise<void> {
    if (entity.lifecycle.state !== "decaying") return

    const decayDuration = Date.now() - (entity.lifecycle.decayStartedAt || Date.now())
    const expectedDecayPeriod = entity.temporal.ttl * 0.1

    if (decayDuration < expectedDecayPeriod * 0.1) {
      // Decaying 10x faster than expected
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.RAPID_DECAY,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "low",
        description: "Entity decaying faster than expected",
        evidence: { decayDuration, expectedDecayPeriod },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
    }
  }

  /**
   * Detect: Capabilities leaking (not properly revoked)
   */
  private async detectCapabilityLeak(entity: Entity): Promise<void> {
    let leakedCount = 0

    for (const [capId, cap] of entity.capabilities.capabilities) {
      // Check if capability expired but still has strength
      if (cap.expiresAt !== null && cap.expiresAt < Date.now() && cap.strength > 0) {
        leakedCount++
      }
    }

    if (leakedCount > 0) {
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.CAPABILITY_LEAK,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "medium",
        description: `${leakedCount} expired capabilities still active`,
        evidence: { leakedCount },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
      logger.log("WARN", "AnomalyDetection", "ANOMALY DETECTED:", anomaly.description)
    }
  }

  /**
   * Detect: Temporal inconsistencies
   */
  private async detectTemporalAnomaly(entity: Entity): Promise<void> {
    // Creation time in the future
    if (entity.lifecycle.createdAt > Date.now() + 60000) {
      const anomaly: Anomaly = {
        id: `anom_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        type: AnomalyType.TEMPORAL_ANOMALY,
        detectedAt: Date.now(),
        entityId: entity.id,
        severity: "high",
        description: "Entity created in the future",
        evidence: { createdAt: entity.lifecycle.createdAt, now: Date.now() },
        healed: false,
      }

      this.detectedAnomalies.push(anomaly)
      logger.log("WARN", "AnomalyDetection", "ANOMALY DETECTED:", anomaly.description)
    }
  }

  /**
   * Heal detected anomalies
   */
  private async healAnomalies(): Promise<void> {
    const unhealed = this.detectedAnomalies.filter((a) => !a.healed)

    for (const anomaly of unhealed) {
      const healed = await this.healAnomaly(anomaly)
      if (healed) {
        anomaly.healed = true
        logger.log("INFO", "AnomalyDetection", "HEALED:", [anomaly.type, "-", anomaly.description])
      }
    }
  }

  /**
   * Heal a specific anomaly
   */
  private async healAnomaly(anomaly: Anomaly): Promise<boolean> {
    if (!anomaly.entityId) return false

    const entity = await entityStore.get(anomaly.entityId)
    if (!entity) return false

    switch (anomaly.type) {
      case AnomalyType.CAPABILITY_EXPLOSION:
        // Remove expired capabilities
        for (const [capId, cap] of entity.capabilities.capabilities) {
          if (cap.expiresAt !== null && cap.expiresAt < Date.now()) {
            capabilityEngine.revoke(entity.id, capId)
          }
        }
        anomaly.healingAction = "Removed expired capabilities"
        await entityStore.put(entity)
        return true

      case AnomalyType.ZOMBIE_ENTITY:
        // Terminate the entity
        lifecycleEngine.terminate(entity.id, "Healed zombie entity anomaly")
        anomaly.healingAction = "Terminated entity"
        return true

      case AnomalyType.CAPABILITY_LEAK:
        // Force revoke leaked capabilities
        for (const [capId, cap] of entity.capabilities.capabilities) {
          if (cap.expiresAt !== null && cap.expiresAt < Date.now()) {
            cap.strength = 0
            capabilityEngine.revoke(entity.id, capId)
          }
        }
        anomaly.healingAction = "Revoked leaked capabilities"
        await entityStore.put(entity)
        return true

      case AnomalyType.TEMPORAL_ANOMALY:
        // Correct creation time
        entity.lifecycle.createdAt = Date.now()
        anomaly.healingAction = "Corrected creation timestamp"
        await entityStore.put(entity)
        return true

      case AnomalyType.RELATIONSHIP_LOOP:
        // Break weakest link in loop
        let weakestRel: EntityRelationship | null = null
        let weakestStrength = 1.0

        for (const rel of entity.metadata.relationships) {
          if (rel.strength < weakestStrength) {
            weakestStrength = rel.strength
            weakestRel = rel
          }
        }

        if (weakestRel) {
          const index = entity.metadata.relationships.indexOf(weakestRel)
          entity.metadata.relationships.splice(index, 1)
          anomaly.healingAction = "Removed weakest relationship to break loop"
          await entityStore.put(entity)
          return true
        }
        return false

      default:
        return false
    }
  }

  /**
   * Get detected anomalies
   */
  getAnomalies(options: { type?: AnomalyType; severity?: string; healed?: boolean } = {}): Anomaly[] {
    let filtered = [...this.detectedAnomalies]

    if (options.type) {
      filtered = filtered.filter((a) => a.type === options.type)
    }

    if (options.severity) {
      filtered = filtered.filter((a) => a.severity === options.severity)
    }

    if (options.healed !== undefined) {
      filtered = filtered.filter((a) => a.healed === options.healed)
    }

    return filtered
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalDetected: number
    totalHealed: number
    byType: Record<string, number>
    bySeverity: Record<string, number>
  } {
    const byType: Record<string, number> = {}
    const bySeverity: Record<string, number> = {}

    for (const anomaly of this.detectedAnomalies) {
      byType[anomaly.type] = (byType[anomaly.type] || 0) + 1
      bySeverity[anomaly.severity] = (bySeverity[anomaly.severity] || 0) + 1
    }

    return {
      totalDetected: this.detectedAnomalies.length,
      totalHealed: this.detectedAnomalies.filter((a) => a.healed).length,
      byType,
      bySeverity,
    }
  }
}

export const anomalyDetection = new AnomalyDetectionEngine()
