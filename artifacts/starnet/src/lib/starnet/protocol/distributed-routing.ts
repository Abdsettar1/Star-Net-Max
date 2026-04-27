import { logger } from "../core"
/**
 * Distributed Routing Protocol
 * Routes messages through the P2P network
 */

import { peerDiscovery } from "./peer-discovery"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface RouteRequest {
  targetPeerId: string
  payload: unknown
  maxHops: number
  timestamp: number
}

export interface RouteResponse {
  success: boolean
  path: string[]
  hops: number
  latency: number
  error?: string
}

export interface RouteMetrics {
  totalRoutes: number
  successfulRoutes: number
  failedRoutes: number
  avgHops: number
  avgLatency: number
}

// ═══════════════════════════════════════════════════════════════
// DISTRIBUTED ROUTING
// ═══════════════════════════════════════════════════════════════

class DistributedRouting {
  private localPeerId = ""
  private routingTable = new Map<string, string[]>() // targetId -> [path]
  private metrics: RouteMetrics = {
    totalRoutes: 0,
    successfulRoutes: 0,
    failedRoutes: 0,
    avgHops: 0,
    avgLatency: 0,
  }

  /**
   * Initialize routing
   */
  async initialize(peerId: string): Promise<void> {
    this.localPeerId = peerId
    logger.log("INFO", "DistributedRouting", "Initialized for peer:", peerId.substring(0, 16))
  }

  /**
   * Route a message to target peer
   */
  async route(targetPeerId: string, payload: unknown): Promise<RouteResponse> {
    const startTime = Date.now()
    this.metrics.totalRoutes++

    try {
      // Find path to target
      const path = await this.findPath(targetPeerId)

      if (path.length === 0) {
        this.metrics.failedRoutes++
        return {
          success: false,
          path: [],
          hops: 0,
          latency: Date.now() - startTime,
          error: "No route found to target peer",
        }
      }

      // Simulate routing through path
      const latency = Date.now() - startTime
      const hops = path.length

      // Update metrics
      this.metrics.successfulRoutes++
      this.metrics.avgHops =
        (this.metrics.avgHops * (this.metrics.successfulRoutes - 1) + hops) / this.metrics.successfulRoutes
      this.metrics.avgLatency =
        (this.metrics.avgLatency * (this.metrics.successfulRoutes - 1) + latency) / this.metrics.successfulRoutes

      return {
        success: true,
        path,
        hops,
        latency,
      }
    } catch (error) {
      this.metrics.failedRoutes++
      return {
        success: false,
        path: [],
        hops: 0,
        latency: Date.now() - startTime,
        error: String(error),
      }
    }
  }

  /**
   * Find path to target peer using DHT
   */
  private async findPath(targetPeerId: string): Promise<string[]> {
    // Check if we know the target directly
    const peers = peerDiscovery.getPeers()
    const directPeer = peers.find((p) => p.id === targetPeerId)

    if (directPeer) {
      return [this.localPeerId, targetPeerId]
    }

    // Find closest peers to target
    const closestPeers = peerDiscovery.findClosestPeers(targetPeerId, 3)

    if (closestPeers.length === 0) {
      return []
    }

    // Return path through closest peer
    return [this.localPeerId, closestPeers[0].id, targetPeerId]
  }

  /**
   * Get routing metrics
   */
  getMetrics(): RouteMetrics {
    return { ...this.metrics }
  }

  /**
   * Clear routing table
   */
  clearRoutingTable(): void {
    this.routingTable.clear()
  }

  /**
   * Get routing table size
   */
  getRoutingTableSize(): number {
    return this.routingTable.size
  }
}

// Singleton instance
export const distributedRouting = new DistributedRouting()
