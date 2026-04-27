import { logger } from "../core"
/**
 * Substrate Engine
 * Coordinates all substrate components and provides unified API
 */

import type { Entity } from "./entity"
import { lifecycleEngine } from "./lifecycle-engine"
import { capabilityEngine, type CapabilityGrant } from "./capability-engine"
import { entityStore } from "./entity-store"
import { adapters } from "./adapters"

/**
 * Snapshot of substrate health, returned by {@link SubstrateEngine.getStats}.
 */
export interface SubstrateStats {
  store: ReturnType<typeof entityStore.getStats>
  lifecycle: ReturnType<typeof lifecycleEngine.getStats>
  adapters: string[]
}

const MAINTENANCE_INTERVAL = 60000 // 1 minute

class SubstrateEngine {
  private initialized = false
  private maintenanceInterval: NodeJS.Timeout | null = null

  /**
   * Initialize the substrate layer
   */
  async initialize(): Promise<void> {
    if (this.initialized) return

    logger.log("INFO", "Substrate", "Initializing...")

    // Start lifecycle engine
    lifecycleEngine.start()

    // Start maintenance tasks
    this.startMaintenance()

    this.initialized = true
    logger.log("INFO", "Substrate", "Initialized successfully")
  }

  /**
   * Create and store an entity
   */
  async createEntity(entity: Entity): Promise<void> {
    // Store the entity first
    await entityStore.put(entity)
    
    // Activate the entity
    lifecycleEngine.activate(entity.id)
  }

  /**
   * Get an entity by ID
   */
  async getEntity(entityId: string): Promise<Entity | null> {
    return entityStore.get(entityId)
  }

  /**
   * Delete an entity
   */
  async deleteEntity(entityId: string): Promise<void> {
    const entity = await entityStore.get(entityId)
    if (entity) {
      lifecycleEngine.terminate(entityId, "manual_deletion")
      await entityStore.put(entity)
    }
  }

  /**
   * Check if entity has capability
   */
  async hasCapability(entityId: string, capabilityType: string): Promise<boolean> {
    const entity = await entityStore.get(entityId)
    if (!entity) return false

    const check = capabilityEngine.check(entityId, capabilityType)
    return check.hasCapability
  }

  /**
   * Grant capability to entity
   */
  async grantCapability(entityId: string, grant: CapabilityGrant): Promise<void> {
    const entity = await entityStore.get(entityId)
    if (!entity) throw new Error("Entity not found")

    capabilityEngine.grant(grant)
    await entityStore.put(entity)
  }

  /**
   * Revoke capability from entity
   */
  async revokeCapability(entityId: string, capabilityId: string): Promise<void> {
    const entity = await entityStore.get(entityId)
    if (!entity) throw new Error("Entity not found")

    capabilityEngine.revoke(entityId, capabilityId)
    await entityStore.put(entity)
  }

  /**
   * Query entities
   */
  async query(options: { type?: string; tag?: string; limit?: number }): Promise<Entity[]> {
    if (options.type) {
      return entityStore.queryByType(options.type, options.limit)
    }

    if (options.tag) {
      return entityStore.queryByTag(options.tag, options.limit)
    }

    return []
  }

  /**
   * Get substrate statistics
   */
  getStats(): SubstrateStats {
    return {
      store: entityStore.getStats(),
      lifecycle: lifecycleEngine.getStats(),
      adapters: Object.keys(adapters),
    }
  }

  /**
   * Start maintenance tasks
   */
  private startMaintenance(): void {
    this.maintenanceInterval = setInterval(async () => {
      const entities = entityStore.getAllFromCache()

      for (const entity of entities) {
        // Update lifecycle states
        await entityStore.updateLifecycleState(entity.id)

        // Decay capabilities
        await entityStore.decayCapabilities(entity.id, MAINTENANCE_INTERVAL)
      }
    }, MAINTENANCE_INTERVAL)
  }

  /**
   * Shutdown substrate
   */
  shutdown(): void {
    if (this.maintenanceInterval) {
      clearInterval(this.maintenanceInterval)
    }

    lifecycleEngine.stop()

    this.initialized = false
    logger.log("INFO", "Substrate", "Shutdown complete")
  }
}

export const substrateEngine = new SubstrateEngine()
