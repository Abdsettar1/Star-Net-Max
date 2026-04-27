import { peerDiscovery } from "./peer-discovery"
import { consensusEngine } from "./consensus"
import { logger } from "../core"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface ByzantineNode {
  peerId: string
  suspicionLevel: number // 0-100
  violations: ByzantineViolation[]
  firstDetected: number
  lastViolation: number
  quarantined: boolean
}

export interface ByzantineViolation {
  type: "conflicting_signatures" | "double_voting" | "invalid_data" | "replay_attack" | "timing_anomaly"
  severity: "low" | "medium" | "high" | "critical"
  timestamp: number
  evidence: unknown
  verified: boolean
}

export interface BFTConfig {
  maxByzantineNodes: number // f in 3f+1
  suspicionThreshold: number
  quarantineThreshold: number
  verificationQuorum: number
  monitoringInterval: number
}

export interface BFTStats {
  totalNodes: number
  suspiciousNodes: number
  quarantinedNodes: number
  violationsDetected: number
  byzantineToleranceRatio: number
  networkHealth: "excellent" | "good" | "compromised" | "critical"
}

// ═══════════════════════════════════════════════════════════════
// BFT LAYER
// ═══════════════════════════════════════════════════════════════

class ByzantineFaultToleranceLayer {
  private byzantineNodes: Map<string, ByzantineNode> = new Map()
  private messageCache: Map<string, { peerId: string; hash: string; timestamp: number }[]> = new Map()
  private config: BFTConfig = {
    maxByzantineNodes: 1, // Can tolerate 1 byzantine node in network of 4+ (3f+1 where f=1)
    suspicionThreshold: 40,
    quarantineThreshold: 70,
    verificationQuorum: 3,
    monitoringInterval: 30000, // 30 seconds
  }
  private monitoringInterval: NodeJS.Timeout | null = null
  private initialized = false

  /**
   * Initialize BFT layer
   */
  async initialize(config?: Partial<BFTConfig>): Promise<void> {
    if (this.initialized) return

    if (config) {
      this.config = { ...this.config, ...config }
    }

    logger.log("INFO", "BFT", "Initializing Byzantine Fault Tolerance layer...")

    this.startMonitoring()

    this.initialized = true
    logger.log("INFO", "BFT", "Initialized with max byzantine nodes:", this.config.maxByzantineNodes)
  }

  /**
   * Verify message for byzantine behavior
   */
  async verifyMessage(
    peerId: string,
    messageHash: string,
    signature: string,
    timestamp: number,
  ): Promise<{
    valid: boolean
    violations: ByzantineViolation[]
  }> {
    const violations: ByzantineViolation[] = []

    await this.checkDoubleVoting(peerId, messageHash, violations)

    await this.checkReplayAttack(peerId, messageHash, timestamp, violations)

    await this.checkTimingAnomaly(peerId, timestamp, violations)

    this.cacheMessage(peerId, messageHash, timestamp)

    if (violations.length > 0) {
      await this.recordViolations(peerId, violations)
    }

    return {
      valid: violations.length === 0,
      violations,
    }
  }

  /**
   * Check for double voting (conflicting messages)
   */
  private async checkDoubleVoting(
    peerId: string,
    messageHash: string,
    violations: ByzantineViolation[],
  ): Promise<void> {
    const cached = this.messageCache.get(peerId) || []

    for (const entry of cached) {
      if (entry.hash !== messageHash && Math.abs(entry.timestamp - Date.now()) < 5000) {
        violations.push({
          type: "conflicting_signatures",
          severity: "high",
          timestamp: Date.now(),
          evidence: { currentHash: messageHash, conflictingHash: entry.hash },
          verified: false,
        })
      }
    }
  }

  /**
   * Check for replay attacks
   */
  private async checkReplayAttack(
    peerId: string,
    messageHash: string,
    timestamp: number,
    violations: ByzantineViolation[],
  ): Promise<void> {
    const cached = this.messageCache.get(peerId) || []

    for (const entry of cached) {
      if (entry.hash === messageHash) {
        violations.push({
          type: "replay_attack",
          severity: "critical",
          timestamp: Date.now(),
          evidence: { originalTimestamp: entry.timestamp, replayTimestamp: timestamp },
          verified: true,
        })
        break
      }
    }
  }

  /**
   * Check for timing anomalies
   */
  private async checkTimingAnomaly(peerId: string, timestamp: number, violations: ByzantineViolation[]): Promise<void> {
    const now = Date.now()
    const diff = Math.abs(now - timestamp)

    if (diff > 300000) {
      // 5 minutes
      violations.push({
        type: "timing_anomaly",
        severity: "medium",
        timestamp: now,
        evidence: { messageTimestamp: timestamp, currentTime: now, diff },
        verified: true,
      })
    }
  }

  /**
   * Cache message for future verification
   */
  private cacheMessage(peerId: string, messageHash: string, timestamp: number): void {
    const cached = this.messageCache.get(peerId) || []

    cached.push({ peerId, hash: messageHash, timestamp })

    if (cached.length > 100) cached.shift()

    this.messageCache.set(peerId, cached)
  }

  /**
   * Record violations for a peer
   */
  private async recordViolations(peerId: string, violations: ByzantineViolation[]): Promise<void> {
    let node = this.byzantineNodes.get(peerId)

    if (!node) {
      node = {
        peerId,
        suspicionLevel: 0,
        violations: [],
        firstDetected: Date.now(),
        lastViolation: Date.now(),
        quarantined: false,
      }
    }

    node.violations.push(...violations)
    node.lastViolation = Date.now()

    for (const violation of violations) {
      switch (violation.severity) {
        case "critical":
          node.suspicionLevel += 30
          break
        case "high":
          node.suspicionLevel += 20
          break
        case "medium":
          node.suspicionLevel += 10
          break
        case "low":
          node.suspicionLevel += 5
          break
      }
    }

    node.suspicionLevel = Math.min(100, node.suspicionLevel)

    if (node.suspicionLevel >= this.config.quarantineThreshold && !node.quarantined) {
      await this.quarantineNode(node)
    }

    this.byzantineNodes.set(peerId, node)

    logger.log("INFO", "BFT", "Recorded", [violations.length, "violations for peer:", peerId.substring(0, 16), "Suspicion:", node.suspicionLevel])
  }

  /**
   * Quarantine a byzantine node
   */
  private async quarantineNode(node: ByzantineNode): Promise<void> {
    node.quarantined = true

    await consensusEngine.createProposal("governance", {
      action: "quarantine_node",
      peerId: node.peerId,
      reason: "Byzantine behavior detected",
      violations: node.violations.length,
      suspicionLevel: node.suspicionLevel,
    })

    logger.log("INFO", "BFT", "QUARANTINED byzantine node:", node.peerId.substring(0, 16))
  }

  /**
   * Start monitoring for byzantine behavior
   */
  private startMonitoring(): void {
    this.monitoringInterval = setInterval(async () => {
      await this.performHealthCheck()
    }, this.config.monitoringInterval)
  }

  /**
   * Perform health check
   */
  private async performHealthCheck(): Promise<void> {
    const now = Date.now()
    const decayRate = 5 // Decrease suspicion by 5 every interval

    for (const [peerId, node] of this.byzantineNodes) {
      if (now - node.lastViolation > 600000) {
        // 10 minutes
        node.suspicionLevel = Math.max(0, node.suspicionLevel - decayRate)

        if (node.suspicionLevel < this.config.quarantineThreshold && node.quarantined) {
          node.quarantined = false
          logger.log("INFO", "BFT", "Released peer from quarantine:", peerId.substring(0, 16))
        }

        if (node.suspicionLevel === 0) {
          this.byzantineNodes.delete(peerId)
        }
      }
    }

    const stats = this.getStats()
    if (stats.networkHealth === "compromised" || stats.networkHealth === "critical") {
      logger.log("WARN", "BFT", "Network health compromised! Byzantine nodes:", stats.quarantinedNodes)
    }
  }

  /**
   * Check if node is trusted
   */
  isTrusted(peerId: string): boolean {
    const node = this.byzantineNodes.get(peerId)
    if (!node) return true

    return node.suspicionLevel < this.config.suspicionThreshold && !node.quarantined
  }

  /**
   * Get byzantine node info
   */
  getNodeInfo(peerId: string): ByzantineNode | null {
    return this.byzantineNodes.get(peerId) || null
  }

  /**
   * Get BFT statistics
   */
  getStats(): BFTStats {
    const allPeers = peerDiscovery.getPeers()
    const totalNodes = allPeers.length
    const suspiciousNodes = Array.from(this.byzantineNodes.values()).filter(
      (n) => n.suspicionLevel >= this.config.suspicionThreshold,
    ).length
    const quarantinedNodes = Array.from(this.byzantineNodes.values()).filter((n) => n.quarantined).length
    const violationsDetected = Array.from(this.byzantineNodes.values()).reduce((sum, n) => sum + n.violations.length, 0)

    const byzantineToleranceRatio = totalNodes > 0 ? quarantinedNodes / totalNodes : 0

    const maxTolerable = Math.floor((totalNodes - 1) / 3)
    let networkHealth: BFTStats["networkHealth"] = "excellent"

    if (quarantinedNodes > maxTolerable) {
      networkHealth = "critical"
    } else if (quarantinedNodes === maxTolerable) {
      networkHealth = "compromised"
    } else if (suspiciousNodes > maxTolerable * 0.5) {
      networkHealth = "good"
    }

    return {
      totalNodes,
      suspiciousNodes,
      quarantinedNodes,
      violationsDetected,
      byzantineToleranceRatio,
      networkHealth,
    }
  }

  /**
   * Shutdown BFT layer
   */
  shutdown(): void {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval)
    }
    this.byzantineNodes.clear()
    this.messageCache.clear()
    this.initialized = false
    logger.log("INFO", "BFT", "Shutdown complete")
  }
}

export const bftLayer = new ByzantineFaultToleranceLayer()
