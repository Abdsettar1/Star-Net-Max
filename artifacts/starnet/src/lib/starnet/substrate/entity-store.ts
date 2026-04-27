import { logger } from "../core"
/**
 * Entity Store
 * Centralized storage and retrieval for all entities
 */

import { type Entity, type Capability, EntityInvariants } from "./entity"
import { lifecycleEngine } from "./lifecycle-engine"
import { capabilityEngine } from "./capability-engine"
import { distributedStorage } from "../storage/distributed-storage"

const ENTITY_STORE_PREFIX = "substrate:entity:"
const ENTITY_INDEX_PREFIX = "substrate:index:"

export class EntityStore {
  private memoryCache = new Map<string, Entity>()
  private typeIndices = new Map<string, Set<string>>()

  /**
   * Store an entity
   */
  async put(entity: Entity): Promise<void> {
    // Verify invariants before storing
    const validation = EntityInvariants.verify(entity)
    if (!validation.valid) {
      throw new Error(`Entity invariants violated: ${validation.violations.join(", ")}`)
    }

    // Verify temporal invariants
    const temporalValidation = EntityInvariants.verifyTemporal(entity, Date.now())
    if (!temporalValidation.valid) {
      console.warn(`Entity temporal invariants violated: ${temporalValidation.violations.join(", ")}`)
    }

    // Store in memory cache
    this.memoryCache.set(entity.id, entity)

    // Update type index
    if (!this.typeIndices.has(entity.type)) {
      this.typeIndices.set(entity.type, new Set())
    }
    this.typeIndices.get(entity.type)!.add(entity.id)

    // Persist to distributed storage
    const key = `${ENTITY_STORE_PREFIX}${entity.id}`
    await distributedStorage.setItem(key, entity, {
      ttl: entity.temporal.ttl,
      replicate: true,
    })

    // Update type index in storage
    await this.updateTypeIndex(entity.type, entity.id)

    logger.log("INFO", "EntityStore", "Stored entity:", [entity.type, entity.id.substring(0, 16)])
  }

  /**
   * Get an entity by ID
   */
  async get(entityId: string): Promise<Entity | null> {
    // Try memory cache first
    let entity = this.memoryCache.get(entityId)

    if (!entity) {
      // Try distributed storage
      const key = `${ENTITY_STORE_PREFIX}${entityId}`
      const stored = await distributedStorage.getItem(key)

      if (stored) {
        entity = stored as Entity
        // The IndexedDB serializer turns the `capabilities` Map into a plain
        // object — reconstruct it as a Map. Cast to `unknown` first so we
        // don't lose type-checking elsewhere.
        const rawCaps = entity.capabilities.capabilities as unknown
        if (rawCaps && !(rawCaps instanceof Map)) {
          entity.capabilities.capabilities = new Map(
            Object.entries(rawCaps as Record<string, Capability>),
          )
        }
        this.memoryCache.set(entityId, entity)
      }
    }

    if (!entity) {
      return null
    }

    // Check if entity lifecycle state is valid
    if (entity.lifecycle.state === 'terminated') {
      await this.delete(entityId)
      return null
    }

    return entity
  }

  /**
   * Delete an entity
   */
  async delete(entityId: string): Promise<boolean> {
    const entity = this.memoryCache.get(entityId)

    // Remove from memory
    this.memoryCache.delete(entityId)

    // Remove from type index
    if (entity) {
      this.typeIndices.get(entity.type)?.delete(entityId)
    }

    // Remove from distributed storage
    const key = `${ENTITY_STORE_PREFIX}${entityId}`
    await distributedStorage.removeItem(key)

    return true
  }

  /**
   * Query entities by type
   */
  async queryByType(type: string, limit = 100): Promise<Entity[]> {
    const entityIds = this.typeIndices.get(type) || new Set()
    const entities: Entity[] = []

    for (const id of Array.from(entityIds).slice(0, limit)) {
      const entity = await this.get(id)
      if (entity) {
        entities.push(entity)
      }
    }

    return entities
  }

  /**
   * Query entities by tag
   */
  async queryByTag(tag: string, limit = 100): Promise<Entity[]> {
    const entities: Entity[] = []

    for (const [id, entity] of this.memoryCache) {
      if (entity.metadata.tags.includes(tag)) {
        entities.push(entity)
      }

      if (entities.length >= limit) break
    }

    return entities
  }

  /**
   * Update entity lifecycle state
   */
  async updateLifecycleState(entityId: string): Promise<void> {
    const entity = await this.get(entityId)
    if (!entity) return

    // Update lifecycle state based on time
    const now = Date.now()
    const elapsed = now - entity.lifecycle.activatedAt
    const ttlMs = entity.temporal.ttl
    
    let newState = entity.lifecycle.state
    if (elapsed > ttlMs) {
      newState = 'terminated'
    } else if (elapsed > ttlMs * entity.temporal.decayThreshold) {
      newState = 'decaying'
    }
    
    if (newState !== entity.lifecycle.state) {
      entity.lifecycle.state = newState
      await this.put(entity)
    }
  }

  /**
   * Decay all entity capabilities
   */
  async decayCapabilities(entityId: string, deltaTime: number): Promise<void> {
    const entity = await this.get(entityId)
    if (!entity) return

    let changed = false

    for (const [capId, cap] of Array.from(entity.capabilities.capabilities)) {
      // Apply decay based on decay rate
      const decayAmount = cap.decayRate * (deltaTime / 1000) // deltaTime in ms, decay per second
      const newStrength = Math.max(0, cap.strength - decayAmount)
      if (newStrength !== cap.strength) {
        cap.strength = newStrength
        changed = true
      }
    }

    if (changed) {
      await this.put(entity)
    }
  }

  /**
   * Get all entities (for maintenance tasks)
   */
  getAllFromCache(): Entity[] {
    return Array.from(this.memoryCache.values())
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalEntities: number
    entitiesByType: Record<string, number>
    cacheSize: number
  } {
    const entitiesByType: Record<string, number> = {}

    for (const [type, ids] of this.typeIndices) {
      entitiesByType[type] = ids.size
    }

    return {
      totalEntities: this.memoryCache.size,
      entitiesByType,
      cacheSize: this.memoryCache.size,
    }
  }

  private async updateTypeIndex(type: string, entityId: string): Promise<void> {
    const indexKey = `${ENTITY_INDEX_PREFIX}type:${type}`
    const existing = (await distributedStorage.getItem(indexKey)) || []
    const ids = new Set(existing as string[])
    ids.add(entityId)

    await distributedStorage.setItem(indexKey, Array.from(ids), { replicate: false })
  }
}

export const entityStore = new EntityStore()
