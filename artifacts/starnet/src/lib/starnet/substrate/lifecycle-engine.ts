import { logger } from "../core"
/**
 * StarNet Substrate - Lifecycle Engine
 *
 * Manages entity lifecycle transitions and temporal decay.
 * Time is a first-class citizen.
 */

import type { Entity, EntityLifecycleState } from "./entity"
import { EntityInvariants } from "./entity"

// ═══════════════════════════════════════════════════════════════
// LIFECYCLE EVENTS
// ═══════════════════════════════════════════════════════════════

export interface LifecycleEvent {
  entityId: string
  previousState: EntityLifecycleState
  newState: EntityLifecycleState
  timestamp: number
  reason: string
  metadata?: Record<string, unknown>
}

export type LifecycleEventHandler = (event: LifecycleEvent) => void | Promise<void>

// ═══════════════════════════════════════════════════════════════
// LIFECYCLE ENGINE
// ═══════════════════════════════════════════════════════════════

export class LifecycleEngine {
  private entities = new Map<string, Entity>()
  private eventHandlers = new Map<EntityLifecycleState, LifecycleEventHandler[]>()
  private decayInterval: NodeJS.Timeout | null = null
  private isRunning = false

  // Configuration
  private readonly DECAY_CHECK_INTERVAL = 5000 // Check every 5 seconds

  /**
   * Start the lifecycle engine
   */
  start(): void {
    if (this.isRunning) return

    logger.log("INFO", "LifecycleEngine", "Starting...")
    this.isRunning = true

    // Start decay processor
    this.decayInterval = setInterval(() => {
      this.processDecay()
    }, this.DECAY_CHECK_INTERVAL)
  }

  /**
   * Stop the lifecycle engine
   */
  stop(): void {
    if (!this.isRunning) return

    logger.log("INFO", "LifecycleEngine", "Stopping...")
    this.isRunning = false

    if (this.decayInterval) {
      clearInterval(this.decayInterval)
      this.decayInterval = null
    }
  }

  /**
   * Register an entity with the lifecycle engine
   */
  register(entity: Entity): void {
    // Verify invariants
    const validation = EntityInvariants.verify(entity)
    if (!validation.valid) {
      throw new Error(`Entity invariants violated: ${validation.violations.join(", ")}`)
    }

    this.entities.set(entity.id, entity)
    logger.log("INFO", "LifecycleEngine", "Registered entity:", [entity.id.substring(0, 16), "Type:", entity.type])
  }

  /**
   * Unregister an entity
   */
  unregister(entityId: string): void {
    this.entities.delete(entityId)
  }

  /**
   * Activate an entity (birth -> active)
   */
  activate(entityId: string): boolean {
    const entity = this.entities.get(entityId)
    if (!entity) return false

    if (entity.lifecycle.state !== "birth") {
      logger.log("WARN", "LifecycleEngine", "Cannot activate entity not in birth state:", entityId)
      return false
    }

    entity.lifecycle.state = "active"
    entity.lifecycle.activatedAt = Date.now()

    this.emitEvent({
      entityId,
      previousState: "birth",
      newState: "active",
      timestamp: Date.now(),
      reason: "Entity activated",
    })

    return true
  }

  /**
   * Renew an entity's TTL
   */
  renew(entityId: string, additionalTime?: number): { success: boolean; message: string } {
    const entity = this.entities.get(entityId)
    if (!entity) {
      return { success: false, message: "Entity not found" }
    }

    if (!entity.temporal.canRenew) {
      return { success: false, message: "Entity cannot be renewed" }
    }

    // Check if entity is in valid state for renewal
    if (entity.lifecycle.state === "terminated") {
      return { success: false, message: "Cannot renew terminated entity" }
    }

    // Add renewal time
    const renewalAmount = additionalTime || entity.temporal.ttl
    entity.temporal.ttl += renewalAmount

    // Reset decay state if entity was aging/decaying
    if (entity.lifecycle.state === "aging" || entity.lifecycle.state === "decaying") {
      entity.lifecycle.state = "active"
      entity.lifecycle.decayStartedAt = undefined
    }

    logger.log("INFO", "LifecycleEngine", "Renewed entity:", [entityId.substring(0, 16), "Added:", renewalAmount, "ms"])

    return { success: true, message: "Entity renewed successfully" }
  }

  /**
   * Transform an entity into another entity
   */
  transform(entityId: string, newEntity: Entity): boolean {
    const oldEntity = this.entities.get(entityId)
    if (!oldEntity) return false

    // Mark old entity as transformed
    oldEntity.lifecycle.state = "transformed"
    oldEntity.lifecycle.transformedInto = newEntity.id
    oldEntity.lifecycle.terminatedAt = Date.now()

    // Register new entity
    this.register(newEntity)

    this.emitEvent({
      entityId,
      previousState: oldEntity.lifecycle.state,
      newState: "transformed",
      timestamp: Date.now(),
      reason: "Entity transformed",
      metadata: { newEntityId: newEntity.id },
    })

    return true
  }

  /**
   * Terminate an entity
   */
  terminate(entityId: string, reason: string): boolean {
    const entity = this.entities.get(entityId)
    if (!entity) return false

    const previousState = entity.lifecycle.state
    entity.lifecycle.state = "terminated"
    entity.lifecycle.terminatedAt = Date.now()

    this.emitEvent({
      entityId,
      previousState,
      newState: "terminated",
      timestamp: Date.now(),
      reason,
    })

    // Remove from active tracking after a grace period
    setTimeout(() => {
      this.unregister(entityId)
    }, 60000) // 1 minute grace period

    return true
  }

  /**
   * Process entity decay
   */
  private processDecay(): void {
    const now = Date.now()

    for (const [entityId, entity] of Array.from(this.entities)) {
      // Skip terminated entities
      if (entity.lifecycle.state === "terminated" || entity.lifecycle.state === "transformed") {
        continue
      }

      // Calculate entity age
      const age = now - entity.lifecycle.activatedAt
      const remainingLife = entity.temporal.ttl - age
      const lifePercentage = age / entity.temporal.ttl

      // Check if entity should enter aging state
      if (lifePercentage >= entity.temporal.decayThreshold && entity.lifecycle.state === "active") {
        entity.lifecycle.state = "aging"
        this.emitEvent({
          entityId,
          previousState: "active",
          newState: "aging",
          timestamp: now,
          reason: "Entity reached decay threshold",
        })
      }

      // Check if entity should start decaying
      if (remainingLife <= 0 && entity.lifecycle.state !== "decaying") {
        entity.lifecycle.state = "decaying"
        entity.lifecycle.decayStartedAt = now
        this.emitEvent({
          entityId,
          previousState: entity.lifecycle.state,
          newState: "decaying",
          timestamp: now,
          reason: "Entity TTL expired",
        })
      }

      // Process capability decay
      this.processCapabilityDecay(entity, now)

      // Terminate fully decayed entities
      if (entity.lifecycle.state === "decaying") {
        const decayDuration = now - (entity.lifecycle.decayStartedAt || now)
        const decayPeriod = entity.temporal.ttl * 0.1 // 10% of TTL for decay

        if (decayDuration >= decayPeriod) {
          this.terminate(entityId, "Entity fully decayed")
        }
      }
    }
  }

  /**
   * Process capability decay for an entity
   */
  private processCapabilityDecay(entity: Entity, currentTime: number): void {
    for (const [capId, cap] of Array.from(entity.capabilities.capabilities)) {
      // Check expiration
      if (cap.expiresAt !== null && cap.expiresAt < currentTime) {
        cap.strength = 0
        continue
      }

      // Apply decay rate
      if (cap.decayRate > 0) {
        const timeSinceGrant = currentTime - cap.grantedAt
        const decayAmount = cap.decayRate * (timeSinceGrant / 86400000) // Per day
        cap.strength = Math.max(0, cap.strength - decayAmount)
      }
    }
  }

  /**
   * Get entity lifecycle state
   */
  getState(entityId: string): EntityLifecycleState | null {
    const entity = this.entities.get(entityId)
    return entity ? entity.lifecycle.state : null
  }

  /**
   * Get entity remaining life
   */
  getRemainingLife(entityId: string): number | null {
    const entity = this.entities.get(entityId)
    if (!entity) return null

    const age = Date.now() - entity.lifecycle.activatedAt
    return Math.max(0, entity.temporal.ttl - age)
  }

  /**
   * Get all entities in a specific state
   */
  getEntitiesByState(state: EntityLifecycleState): Entity[] {
    return Array.from(this.entities.values()).filter((e) => e.lifecycle.state === state)
  }

  /**
   * Subscribe to lifecycle events
   */
  on(state: EntityLifecycleState, handler: LifecycleEventHandler): () => void {
    const handlers = this.eventHandlers.get(state) || []
    handlers.push(handler)
    this.eventHandlers.set(state, handlers)

    return () => {
      const idx = handlers.indexOf(handler)
      if (idx > -1) handlers.splice(idx, 1)
    }
  }

  /**
   * Emit lifecycle event
   */
  private emitEvent(event: LifecycleEvent): void {
    const handlers = this.eventHandlers.get(event.newState) || []
    handlers.forEach((handler) => {
      try {
        handler(event)
      } catch (error) {
        logger.log("ERROR", "LifecycleEngine", "Event handler error:", undefined, error)
      }
    })
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalEntities: number
    byState: Record<EntityLifecycleState, number>
    avgRemainingLife: number
  } {
    const stats = {
      totalEntities: this.entities.size,
      byState: {
        birth: 0,
        active: 0,
        aging: 0,
        decaying: 0,
        terminated: 0,
        transformed: 0,
      } as Record<EntityLifecycleState, number>,
      avgRemainingLife: 0,
    }

    let totalRemainingLife = 0
    let activeCount = 0

    for (const entity of Array.from(this.entities.values())) {
      stats.byState[entity.lifecycle.state]++

      if (entity.lifecycle.state === "active" || entity.lifecycle.state === "aging") {
        const remaining = this.getRemainingLife(entity.id)
        if (remaining !== null) {
          totalRemainingLife += remaining
          activeCount++
        }
      }
    }

    stats.avgRemainingLife = activeCount > 0 ? totalRemainingLife / activeCount : 0

    return stats
  }
}

// Singleton instance
export const lifecycleEngine = new LifecycleEngine()
