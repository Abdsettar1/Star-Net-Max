import { logger } from "../core"
/**
 * StarNet Substrate - Capability Engine
 *
 * NO admin. NO owner. NO root. NO roles.
 * Only temporary, context-bound, decaying capabilities.
 */

import type { Entity, Capability } from "./entity"

// ═══════════════════════════════════════════════════════════════
// CAPABILITY OPERATIONS
// ═══════════════════════════════════════════════════════════════

export interface CapabilityGrant {
  capabilityType: string
  targetEntityId: string
  granterEntityId: string
  duration: number // How long the capability lasts
  context: string[] // Contextual restrictions
  strength: number // Initial strength (0.0 to 1.0)
  canDelegate: boolean
  decayRate: number
}

export interface CapabilityCheck {
  hasCapability: boolean
  strength: number
  remainingTime: number
  context: string[]
  reason: string
}

// ═══════════════════════════════════════════════════════════════
// CAPABILITY ENGINE
// ═══════════════════════════════════════════════════════════════

export class CapabilityEngine {
  private entities = new Map<string, Entity>()

  /**
   * Grant a capability to an entity
   */
  grant(request: CapabilityGrant): { success: boolean; capabilityId: string; message: string } {
    const target = this.entities.get(request.targetEntityId)
    if (!target) {
      return { success: false, capabilityId: "", message: "Target entity not found" }
    }

    const granter = this.entities.get(request.granterEntityId)
    if (!granter) {
      return { success: false, capabilityId: "", message: "Granter entity not found" }
    }

    // Check if granter has the capability to grant
    const granterCheck = this.check(request.granterEntityId, `grant.${request.capabilityType}`)
    if (!granterCheck.hasCapability) {
      return {
        success: false,
        capabilityId: "",
        message: "Granter does not have permission to grant this capability",
      }
    }

    // Create capability
    const now = Date.now()
    const capabilityId = `cap_${request.capabilityType}_${now}_${Math.random().toString(36).substring(7)}`

    const capability: Capability = {
      id: capabilityId,
      type: request.capabilityType,
      grantedAt: now,
      expiresAt: request.duration > 0 ? now + request.duration : null,
      context: request.context,
      strength: Math.min(1.0, Math.max(0.0, request.strength)),
      canDelegate: request.canDelegate,
      decayRate: request.decayRate,
    }

    target.capabilities.capabilities.set(capabilityId, capability)

    logger.log("INFO", "CapabilityEngine", "Granted capability:", [request.capabilityType, "to", request.targetEntityId.substring(0, 16)])

    return {
      success: true,
      capabilityId,
      message: "Capability granted successfully",
    }
  }

  /**
   * Revoke a capability from an entity
   */
  revoke(entityId: string, capabilityId: string): boolean {
    const entity = this.entities.get(entityId)
    if (!entity) return false

    const deleted = entity.capabilities.capabilities.delete(capabilityId)

    if (deleted) {
      logger.log("INFO", "CapabilityEngine", "Revoked capability:", [capabilityId, "from", entityId.substring(0, 16)])
    }

    return deleted
  }

  /**
   * Check if an entity has a capability
   */
  check(entityId: string, capabilityType: string, context?: string[]): CapabilityCheck {
    const entity = this.entities.get(entityId)

    if (!entity) {
      return {
        hasCapability: false,
        strength: 0,
        remainingTime: 0,
        context: [],
        reason: "Entity not found",
      }
    }

    const now = Date.now()
    let bestMatch: Capability | null = null
    let bestStrength = 0

    // Find best matching capability
    for (const cap of entity.capabilities.capabilities.values()) {
      // Check if capability type matches
      if (cap.type !== capabilityType) continue

      // Check if capability has expired
      if (cap.expiresAt !== null && cap.expiresAt < now) continue

      // Check if capability has decayed to zero
      if (cap.strength <= 0) continue

      // Check context match
      if (context && context.length > 0) {
        const contextMatch = context.some((ctx) => cap.context.includes(ctx))
        if (!contextMatch && cap.context.length > 0) continue
      }

      // Track best match
      if (cap.strength > bestStrength) {
        bestMatch = cap
        bestStrength = cap.strength
      }
    }

    if (bestMatch) {
      const remainingTime = bestMatch.expiresAt ? Math.max(0, bestMatch.expiresAt - now) : Number.POSITIVE_INFINITY

      return {
        hasCapability: true,
        strength: bestMatch.strength,
        remainingTime,
        context: bestMatch.context,
        reason: "Capability found and valid",
      }
    }

    return {
      hasCapability: false,
      strength: 0,
      remainingTime: 0,
      context: [],
      reason: "No valid capability found",
    }
  }

  /**
   * Delegate a capability to another entity
   */
  delegate(
    fromEntityId: string,
    toEntityId: string,
    capabilityId: string,
    duration: number,
  ): { success: boolean; newCapabilityId: string; message: string } {
    const fromEntity = this.entities.get(fromEntityId)
    const toEntity = this.entities.get(toEntityId)

    if (!fromEntity || !toEntity) {
      return { success: false, newCapabilityId: "", message: "Entity not found" }
    }

    const capability = fromEntity.capabilities.capabilities.get(capabilityId)
    if (!capability) {
      return { success: false, newCapabilityId: "", message: "Capability not found" }
    }

    if (!capability.canDelegate) {
      return { success: false, newCapabilityId: "", message: "Capability cannot be delegated" }
    }

    // Create delegated capability with reduced strength
    const now = Date.now()
    const delegatedCapId = `cap_${capability.type}_delegated_${now}_${Math.random().toString(36).substring(7)}`

    const delegatedCap: Capability = {
      id: delegatedCapId,
      type: capability.type,
      grantedAt: now,
      expiresAt: Math.min(capability.expiresAt || Number.POSITIVE_INFINITY, now + duration),
      context: [...capability.context, `delegated_from:${fromEntityId}`],
      strength: capability.strength * 0.5, // Delegated capabilities are weaker
      canDelegate: false, // Delegated capabilities cannot be re-delegated
      decayRate: capability.decayRate * 2, // Decay faster
    }

    toEntity.capabilities.capabilities.set(delegatedCapId, delegatedCap)

    return {
      success: true,
      newCapabilityId: delegatedCapId,
      message: "Capability delegated successfully",
    }
  }

  /**
   * Get all capabilities of an entity
   */
  getCapabilities(entityId: string): Capability[] {
    const entity = this.entities.get(entityId)
    if (!entity) return []

    return Array.from(entity.capabilities.capabilities.values())
  }

  /**
   * Get active capabilities (non-expired, non-zero strength)
   */
  getActiveCapabilities(entityId: string): Capability[] {
    const capabilities = this.getCapabilities(entityId)
    const now = Date.now()

    return capabilities.filter((cap) => {
      if (cap.strength <= 0) return false
      if (cap.expiresAt !== null && cap.expiresAt < now) return false
      return true
    })
  }

  /**
   * Register entity with capability engine
   */
  registerEntity(entity: Entity): void {
    this.entities.set(entity.id, entity)
  }

  /**
   * Unregister entity
   */
  unregisterEntity(entityId: string): void {
    this.entities.delete(entityId)
  }

  /**
   * Get capability statistics
   */
  getStats(): {
    totalEntities: number
    totalCapabilities: number
    activeCapabilities: number
    avgStrength: number
    byType: Record<string, number>
  } {
    let totalCapabilities = 0
    let activeCapabilities = 0
    let totalStrength = 0
    const byType: Record<string, number> = {}
    const now = Date.now()

    for (const entity of Array.from(this.entities.values())) {
      for (const cap of Array.from(entity.capabilities.capabilities.values())) {
        totalCapabilities++

        const isActive = cap.strength > 0 && (cap.expiresAt === null || cap.expiresAt > now)
        if (isActive) {
          activeCapabilities++
          totalStrength += cap.strength
          byType[cap.type] = (byType[cap.type] || 0) + 1
        }
      }
    }

    return {
      totalEntities: this.entities.size,
      totalCapabilities,
      activeCapabilities,
      avgStrength: activeCapabilities > 0 ? totalStrength / activeCapabilities : 0,
      byType,
    }
  }
}

// Singleton instance
export const capabilityEngine = new CapabilityEngine()
