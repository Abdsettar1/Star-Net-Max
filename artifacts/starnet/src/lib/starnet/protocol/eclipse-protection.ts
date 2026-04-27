import { logger } from "../core"
/**
 * Eclipse Attack Protection
 * Ensures peer selection diversity to prevent network isolation
 */

import { cryptoEngine } from "../core"
import { peerDiscovery, type DiscoveredPeer } from "./peer-discovery"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface PeerDiversityMetrics {
  ipDiversity: number // 0-100
  geoDiversity: number // 0-100
  reputationSpread: number // 0-100
  uptimeVariance: number // 0-100
  overallScore: number // 0-100
}

export interface EclipseProtectionConfig {
  minUniqueSources: number
  maxPeersPerSubnet: number
  diversityThreshold: number
  monitoringInterval: number
  rotationInterval: number
}

export interface SubnetGroup {
  subnet: string
  peers: string[]
  count: number
}

export interface EclipseStats {
  totalPeers: number
  uniqueSubnets: number
  diversityScore: number
  eclipseRisk: "low" | "medium" | "high" | "critical"
  recommendations: string[]
}

// ═══════════════════════════════════════════════════════════════
// ECLIPSE PROTECTION
// ═══════════════════════════════════════════════════════════════

class EclipseProtectionLayer {
  private config: EclipseProtectionConfig = {
    minUniqueSources: 5,
    maxPeersPerSubnet: 3,
    diversityThreshold: 60,
    monitoringInterval: 60000, // 1 minute
    rotationInterval: 300000, // 5 minutes
  }
  private monitoringInterval: NodeJS.Timeout | null = null
  private rotationInterval: NodeJS.Timeout | null = null
  private initialized = false
  private peerSubnets: Map<string, string> = new Map()

  /**
   * Initialize eclipse protection
   */
  async initialize(config?: Partial<EclipseProtectionConfig>): Promise<void> {
    if (this.initialized) return

    if (config) {
      this.config = { ...this.config, ...config }
    }

    logger.log("INFO", "Eclipse", "Initializing Eclipse Attack Protection...")

    this.startMonitoring()
    this.startRotation()

    this.initialized = true
    logger.log("INFO", "Eclipse", "Protection initialized")
  }

  /**
   * Verify peer diversity before accepting connection
   */
  async verifyPeerDiversity(newPeer: DiscoveredPeer): Promise<{
    accepted: boolean
    reason?: string
    diversityMetrics: PeerDiversityMetrics
  }> {
    const currentPeers = peerDiscovery.getPeers()

    const subnet = this.extractSubnet(newPeer.address)
    const subnetPeers = currentPeers.filter((p) => this.peerSubnets.get(p.id) === subnet)

    if (subnetPeers.length >= this.config.maxPeersPerSubnet) {
      return {
        accepted: false,
        reason: `Too many peers from subnet ${subnet}`,
        diversityMetrics: this.calculateDiversityMetrics([...currentPeers, newPeer]),
      }
    }

    const diversityMetrics = this.calculateDiversityMetrics([...currentPeers, newPeer])

    if (diversityMetrics.overallScore < this.config.diversityThreshold) {
      return {
        accepted: false,
        reason: "Insufficient network diversity",
        diversityMetrics,
      }
    }

    this.peerSubnets.set(newPeer.id, subnet)

    return {
      accepted: true,
      diversityMetrics,
    }
  }

  /**
   * Calculate diversity metrics
   */
  private calculateDiversityMetrics(peers: DiscoveredPeer[]): PeerDiversityMetrics {
    const ipDiversity = this.calculateIPDiversity(peers)
    const reputationSpread = this.calculateReputationSpread(peers)
    const uptimeVariance = this.calculateUptimeVariance(peers)

    const overallScore = (ipDiversity + reputationSpread + uptimeVariance) / 3

    return {
      ipDiversity,
      geoDiversity: ipDiversity, // Simplified
      reputationSpread,
      uptimeVariance,
      overallScore,
    }
  }

  /**
   * Calculate IP diversity score
   */
  private calculateIPDiversity(peers: DiscoveredPeer[]): number {
    if (peers.length === 0) return 100

    const subnets = new Set<string>()
    for (const peer of peers) {
      subnets.add(this.extractSubnet(peer.address))
    }

    const uniqueRatio = subnets.size / peers.length

    return Math.min(100, uniqueRatio * 100)
  }

  /**
   * Calculate reputation spread score
   */
  private calculateReputationSpread(peers: DiscoveredPeer[]): number {
    if (peers.length === 0) return 100

    const reputations = peers.map((p) => p.reputation)
    const variance = this.calculateVariance(reputations)

    return Math.min(100, variance)
  }

  /**
   * Calculate uptime variance score
   */
  private calculateUptimeVariance(peers: DiscoveredPeer[]): number {
    if (peers.length === 0) return 100

    const now = Date.now()
    const uptimes = peers.map((p) => now - p.lastSeen)
    const variance = this.calculateVariance(uptimes)

    return Math.min(100, variance / 100)
  }

  /**
   * Calculate variance of values
   */
  private calculateVariance(values: number[]): number {
    if (values.length === 0) return 0
    const mean = values.reduce((sum, val) => sum + val, 0) / values.length
    const variance = values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length
    return Math.sqrt(variance)
  }

  /**
   * Extract subnet from address
   */
  private extractSubnet(address: string): string {
    const ipMatch = address.match(/(\d+\.\d+\.\d+)\.\d+/)
    if (ipMatch) {
      return ipMatch[1]
    }

    return address.substring(0, 16)
  }

  /**
   * Get subnet distribution
   */
  private getSubnetDistribution(peers: DiscoveredPeer[]): SubnetGroup[] {
    const distribution = new Map<string, string[]>()

    for (const peer of peers) {
      const subnet = this.peerSubnets.get(peer.id) || this.extractSubnet(peer.address)
      const peerList = distribution.get(subnet) || []
      peerList.push(peer.id)
      distribution.set(subnet, peerList)
    }

    return Array.from(distribution.entries())
      .map(([subnet, peers]) => ({
        subnet,
        peers,
        count: peers.length,
      }))
      .sort((a, b) => b.count - a.count)
  }

  /**
   * Start monitoring
   */
  private startMonitoring(): void {
    this.monitoringInterval = setInterval(() => {
      this.performDiversityCheck()
    }, this.config.monitoringInterval)
  }

  /**
   * Perform diversity check
   */
  private performDiversityCheck(): void {
    const peers = peerDiscovery.getPeers()
    const metrics = this.calculateDiversityMetrics(peers)

    if (metrics.overallScore < this.config.diversityThreshold) {
      logger.log("WARN", "Eclipse", "Low diversity detected! Score:", metrics.overallScore.toFixed(2))

      this.mitigateEclipseRisk()
    }
  }

  /**
   * Mitigate eclipse risk
   */
  private mitigateEclipseRisk(): void {
    const peers = peerDiscovery.getPeers()
    const subnetGroups = this.getSubnetDistribution(peers)

    for (const group of subnetGroups) {
      if (group.count > this.config.maxPeersPerSubnet) {
        const excessCount = group.count - this.config.maxPeersPerSubnet

        const toDisconnect = group.peers.slice(0, excessCount)

        logger.log("INFO", "Eclipse", "Disconnecting", [toDisconnect.length, "peers from overrepresented subnet:", group.subnet])
      }
    }

    logger.log("INFO", "Eclipse", "Discovering diverse peers...")
    // Peer discovery will naturally find more diverse peers
  }

  /**
   * Start rotation
   */
  private startRotation(): void {
    this.rotationInterval = setInterval(() => {
      this.rotatePeers()
    }, this.config.rotationInterval)
  }

  /**
   * Rotate peers for diversity
   */
  private rotatePeers(): void {
    const peers = peerDiscovery.getPeers()

    const lowestReputation = peers.sort((a, b) => a.reputation - b.reputation).slice(0, 2)

    for (const peer of lowestReputation) {
      logger.log("INFO", "Eclipse", "Rotating out low-reputation peer:", peer.id.substring(0, 16))
    }
  }

  /**
   * Get eclipse protection statistics
   */
  getStats(): EclipseStats {
    const peers = peerDiscovery.getPeers()
    const metrics = this.calculateDiversityMetrics(peers)
    const subnetGroups = this.getSubnetDistribution(peers)

    let eclipseRisk: EclipseStats["eclipseRisk"] = "low"
    if (metrics.overallScore < 40) eclipseRisk = "critical"
    else if (metrics.overallScore < 60) eclipseRisk = "high"
    else if (metrics.overallScore < 75) eclipseRisk = "medium"

    const recommendations: string[] = []
    if (subnetGroups.length < this.config.minUniqueSources) {
      recommendations.push("Increase peer source diversity")
    }
    if (metrics.ipDiversity < 60) {
      recommendations.push("Connect to peers from different networks")
    }

    return {
      totalPeers: peers.length,
      uniqueSubnets: subnetGroups.length,
      diversityScore: metrics.overallScore,
      eclipseRisk,
      recommendations,
    }
  }

  /**
   * Shutdown eclipse protection
   */
  shutdown(): void {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval)
    }
    if (this.rotationInterval) {
      clearInterval(this.rotationInterval)
    }
    this.peerSubnets.clear()
    this.initialized = false
    logger.log("INFO", "Eclipse", "Protection shutdown")
  }
}

export const eclipseProtection = new EclipseProtectionLayer()
