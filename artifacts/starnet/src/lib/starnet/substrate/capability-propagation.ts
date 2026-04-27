import { capabilityEngine } from "./capability-engine"
import { entityStore } from "./entity-store"
import { logger } from "../core"

// ═══════════════════════════════════════════════════════════════
// CAPABILITY CHAIN TRACKING
// ═══════════════════════════════════════════════════════════════

export interface CapabilityChain {
  rootCapabilityId: string
  rootEntityId: string
  delegations: Array<{
    fromEntityId: string
    toEntityId: string
    capabilityId: string
    grantedAt: number
  }>
  depth: number
}

// ═══════════════════════════════════════════════════════════════
// PROPAGATION ENGINE
// ═══════════════════════════════════════════════════════════════

export class CapabilityPropagationEngine {
  private delegationChains = new Map<string, CapabilityChain>()
  private capabilityToChain = new Map<string, string>() // capId -> chainId

  /**
   * Track a capability delegation
   */
  trackDelegation(fromEntityId: string, toEntityId: string, originalCapId: string, delegatedCapId: string): void {
    // Find existing chain or create new one
    const existingChainId = this.capabilityToChain.get(originalCapId)

    if (existingChainId) {
      // Extend existing chain
      const chain = this.delegationChains.get(existingChainId)!
      chain.delegations.push({
        fromEntityId,
        toEntityId,
        capabilityId: delegatedCapId,
        grantedAt: Date.now(),
      })
      chain.depth++

      // Map new capability to chain
      this.capabilityToChain.set(delegatedCapId, existingChainId)
    } else {
      // Create new chain
      const chainId = `chain_${Date.now()}_${Math.random().toString(36).substring(7)}`

      const chain: CapabilityChain = {
        rootCapabilityId: originalCapId,
        rootEntityId: fromEntityId,
        delegations: [
          {
            fromEntityId,
            toEntityId,
            capabilityId: delegatedCapId,
            grantedAt: Date.now(),
          },
        ],
        depth: 1,
      }

      this.delegationChains.set(chainId, chain)
      this.capabilityToChain.set(originalCapId, chainId)
      this.capabilityToChain.set(delegatedCapId, chainId)
    }

    logger.log("INFO", "CapabilityPropagation", "Tracked delegation:", [originalCapId.substring(0, 16), "->", delegatedCapId.substring(0, 16)])
  }

  /**
   * Revoke a capability and propagate through delegation chain
   */
  async revokeWithPropagation(entityId: string, capabilityId: string): Promise<number> {
    const chainId = this.capabilityToChain.get(capabilityId)
    if (!chainId) {
      // Simple revocation, no chain
      capabilityEngine.revoke(entityId, capabilityId)
      return 1
    }

    const chain = this.delegationChains.get(chainId)!
    let revokedCount = 0

    // Find position in chain
    const targetIndex = chain.delegations.findIndex((d) => d.capabilityId === capabilityId)

    if (targetIndex === -1) {
      logger.log("WARN", "CapabilityPropagation", "Capability not found in chain:", capabilityId)
      return 0
    }

    // Revoke this capability and all downstream delegations
    for (let i = targetIndex; i < chain.delegations.length; i++) {
      const delegation = chain.delegations[i]
      const success = capabilityEngine.revoke(delegation.toEntityId, delegation.capabilityId)

      if (success) {
        revokedCount++
        this.capabilityToChain.delete(delegation.capabilityId)
      }
    }

    // Remove revoked delegations from chain
    chain.delegations.splice(targetIndex)
    chain.depth = chain.delegations.length

    logger.log("INFO", "CapabilityPropagation", "Revoked capability chain:", [revokedCount, "capabilities removed"])

    return revokedCount
  }

  /**
   * Check if a capability is part of a delegation chain
   */
  isInChain(capabilityId: string): boolean {
    return this.capabilityToChain.has(capabilityId)
  }

  /**
   * Get full chain for a capability
   */
  getChain(capabilityId: string): CapabilityChain | null {
    const chainId = this.capabilityToChain.get(capabilityId)
    return chainId ? this.delegationChains.get(chainId) || null : null
  }

  /**
   * Validate chain integrity
   */
  async validateChain(chainId: string): Promise<{ valid: boolean; brokenAt?: number }> {
    const chain = this.delegationChains.get(chainId)
    if (!chain) return { valid: false }

    // Check each delegation in sequence
    for (let i = 0; i < chain.delegations.length; i++) {
      const delegation = chain.delegations[i]

      // Check if entity still exists
      const entity = await entityStore.get(delegation.toEntityId)
      if (!entity) {
        return { valid: false, brokenAt: i }
      }

      // Check if capability still exists
      const cap = entity.capabilities.capabilities.get(delegation.capabilityId)
      if (!cap) {
        return { valid: false, brokenAt: i }
      }

      // Check if capability is still valid (not expired)
      if (cap.expiresAt !== null && cap.expiresAt < Date.now()) {
        return { valid: false, brokenAt: i }
      }
    }

    return { valid: true }
  }

  /**
   * Clean up broken chains
   */
  async cleanupBrokenChains(): Promise<number> {
    let cleanedCount = 0

    for (const [chainId, chain] of this.delegationChains) {
      const validation = await this.validateChain(chainId)

      if (!validation.valid) {
        // Remove broken portion of chain
        if (validation.brokenAt !== undefined) {
          for (let i = validation.brokenAt; i < chain.delegations.length; i++) {
            const delegation = chain.delegations[i]
            this.capabilityToChain.delete(delegation.capabilityId)
            capabilityEngine.revoke(delegation.toEntityId, delegation.capabilityId)
            cleanedCount++
          }

          chain.delegations.splice(validation.brokenAt)
          chain.depth = chain.delegations.length
        }
      }
    }

    if (cleanedCount > 0) {
      logger.log("INFO", "CapabilityPropagation", "Cleaned up broken chains:", [cleanedCount, "capabilities removed"])
    }

    return cleanedCount
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalChains: number
    totalDelegations: number
    maxDepth: number
    avgDepth: number
  } {
    let totalDelegations = 0
    let maxDepth = 0

    for (const chain of this.delegationChains.values()) {
      totalDelegations += chain.delegations.length
      maxDepth = Math.max(maxDepth, chain.depth)
    }

    const avgDepth = this.delegationChains.size > 0 ? totalDelegations / this.delegationChains.size : 0

    return {
      totalChains: this.delegationChains.size,
      totalDelegations,
      maxDepth,
      avgDepth,
    }
  }
}

export const capabilityPropagation = new CapabilityPropagationEngine()
