import { distributedSignaling, type PeerAnnouncement } from "./signaling"
import { peerDiscovery } from "./peer-discovery"
import { logger } from "../core"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface BootstrapNode {
  peerId: string
  publicKey: JsonWebKey
  endpoints: BootstrapEndpoint[]
  capabilities: string[]
  zone: string
  reliability: number // 0-100
  uptime: number // percentage
  lastSeen: number
  verified: boolean
}

export interface BootstrapEndpoint {
  type: "webrtc" | "websocket" | "http"
  address: string
  port?: number
  protocol: string
}

export interface BootstrapConfig {
  enableAutoDiscovery: boolean
  enableManualSeeds: boolean
  minBootstrapNodes: number
  maxBootstrapNodes: number
  healthCheckInterval: number
  rotationInterval: number
}

export interface BootstrapHealth {
  totalNodes: number
  activeNodes: number
  averageUptime: number
  lastHealthCheck: number
}

// ═══════════════════════════════════════════════════════════════
// BOOTSTRAP SERVICE
// ═══════════════════════════════════════════════════════════════

class BootstrapService {
  private bootstrapNodes: Map<string, BootstrapNode> = new Map()
  private config: BootstrapConfig = {
    enableAutoDiscovery: true,
    enableManualSeeds: true,
    minBootstrapNodes: 5,
    maxBootstrapNodes: 20,
    healthCheckInterval: 30000, // 30 seconds
    rotationInterval: 300000, // 5 minutes
  }
  private healthCheckInterval: NodeJS.Timeout | null = null
  private rotationInterval: NodeJS.Timeout | null = null
  private isInitialized = false

  private seedNodes: string[] = [
    // These would be real bootstrap node IDs in production
    // For now, they are discovered dynamically from DHT
  ]

  /**
   * Initialize bootstrap service
   */
  async initialize(config?: Partial<BootstrapConfig>): Promise<void> {
    if (this.isInitialized) return

    if (config) {
      this.config = { ...this.config, ...config }
    }

    logger.log("INFO", "Bootstrap", "Initializing bootstrap service...")

    await this.discoverBootstrapNodes()

    this.startHealthChecks()

    this.startRotation()

    this.isInitialized = true
    logger.log("INFO", "Bootstrap", "Service initialized with", [this.bootstrapNodes.size, "nodes"])
  }

  /**
   * Discover bootstrap nodes from DHT
   */
  private async discoverBootstrapNodes(): Promise<void> {
    try {
      // Query DHT for announced bootstrap nodes
      const announcements = await distributedSignaling.discoverPeers()

      for (const announcement of announcements) {
        // Check if peer declares itself as bootstrap capable
        if (announcement.capabilities.includes("bootstrap")) {
          await this.addBootstrapNode(announcement)
        }
      }

      logger.log("INFO", "Bootstrap", "Discovered", [this.bootstrapNodes.size, "bootstrap nodes from DHT"])
    } catch (error) {
      logger.log("ERROR", "Bootstrap", "Failed to discover nodes:", undefined, error)
    }

    if (this.bootstrapNodes.size < this.config.minBootstrapNodes) {
      await this.promoteReliablePeers()
    }
  }

  /**
   * Add a bootstrap node
   */
  private async addBootstrapNode(announcement: PeerAnnouncement): Promise<void> {
    if (this.bootstrapNodes.size >= this.config.maxBootstrapNodes) {
      // Replace least reliable node
      const leastReliable = this.getLeastReliableNode()
      if (leastReliable) {
        this.bootstrapNodes.delete(leastReliable.peerId)
      }
    }

    const node: BootstrapNode = {
      peerId: announcement.peerId,
      publicKey: announcement.publicKey,
      endpoints: this.parseEndpoints(announcement),
      capabilities: announcement.capabilities,
      zone: "global",
      reliability: 50, // Start with neutral score
      uptime: 100,
      lastSeen: announcement.timestamp,
      verified: false,
    }

    const isReachable = await this.verifyNodeReachability(node)
    if (isReachable) {
      node.verified = true
      node.reliability = 75 // Boost initial score for verified nodes
      this.bootstrapNodes.set(node.peerId, node)
      logger.log("INFO", "Bootstrap", "Added verified bootstrap node:", node.peerId.substring(0, 16))
    }
  }

  /**
   * Verify node reachability
   */
  private async verifyNodeReachability(node: BootstrapNode): Promise<boolean> {
    try {
      const peer = await distributedSignaling.findPeer(node.peerId)
      if (!peer) return false

      // Try to ping the node
      const startTime = Date.now()
      // In production, send actual ping via WebRTC
      await new Promise((resolve) => setTimeout(resolve, 100)) // Simulate ping
      const latency = Date.now() - startTime

      // Good latency indicates reachable node
      return latency < 1000
    } catch (error) {
      logger.log("WARN", "Bootstrap", "Node verification failed:", node.peerId.substring(0, 16))
      return false
    }
  }

  /**
   * Parse endpoints from announcement
   */
  private parseEndpoints(announcement: PeerAnnouncement): BootstrapEndpoint[] {
    const endpoints: BootstrapEndpoint[] = []

    // WebRTC is always available
    endpoints.push({
      type: "webrtc",
      address: announcement.peerId,
      protocol: "starnet-webrtc",
    })

    // Parse multiaddr if available
    if (announcement.multiaddr && announcement.multiaddr.length > 0) {
      for (const addr of announcement.multiaddr) {
        // Parse multiaddr format: /ip4/127.0.0.1/tcp/4001
        const parts = addr.split("/")
        if (parts.length >= 5) {
          endpoints.push({
            type: parts[3] === "tcp" ? "websocket" : "webrtc",
            address: parts[2],
            port: Number.parseInt(parts[4]),
            protocol: parts[3],
          })
        }
      }
    }

    return endpoints
  }

  /**
   * Promote reliable peers to bootstrap status
   */
  private async promoteReliablePeers(): Promise<void> {
    const allPeers = peerDiscovery.getPeers()

    // Find high-reputation peers with good uptime
    const candidates = allPeers
      .filter((peer) => peer.reputation > 70 && peer.latency < 200)
      .sort((a, b) => b.reputation - a.reputation)
      .slice(0, this.config.minBootstrapNodes)

    for (const peer of candidates) {
      const node: BootstrapNode = {
        peerId: peer.id,
        publicKey: peer.publicKey as unknown as JsonWebKey,
        endpoints: [
          {
            type: "webrtc",
            address: peer.address,
            protocol: "starnet-webrtc",
          },
        ],
        capabilities: peer.capabilities.map((c) => c.toString()),
        zone: peer.zone,
        reliability: peer.reputation,
        uptime: 100,
        lastSeen: peer.lastSeen,
        verified: true,
      }

      this.bootstrapNodes.set(node.peerId, node)
    }

    logger.log("INFO", "Bootstrap", "Promoted", [candidates.length, "reliable peers to bootstrap status"])
  }

  /**
   * Start health checks
   */
  private startHealthChecks(): void {
    this.healthCheckInterval = setInterval(async () => {
      await this.performHealthCheck()
    }, this.config.healthCheckInterval)
  }

  /**
   * Perform health check on all bootstrap nodes
   */
  private async performHealthCheck(): Promise<void> {
    const now = Date.now()
    const staleThreshold = 120000 // 2 minutes

    for (const [peerId, node] of this.bootstrapNodes) {
      // Check if node is stale
      if (now - node.lastSeen > staleThreshold) {
        node.reliability = Math.max(0, node.reliability - 10)
        node.uptime = Math.max(0, node.uptime - 5)
      } else {
        // Node is active, boost reliability
        node.reliability = Math.min(100, node.reliability + 2)
        node.uptime = Math.min(100, node.uptime + 1)
      }

      // Remove completely unreliable nodes
      if (node.reliability < 10) {
        this.bootstrapNodes.delete(peerId)
        logger.log("INFO", "Bootstrap", "Removed unreliable node:", peerId.substring(0, 16))
      }
    }

    // Ensure minimum bootstrap nodes
    if (this.bootstrapNodes.size < this.config.minBootstrapNodes) {
      await this.discoverBootstrapNodes()
    }
  }

  /**
   * Start rotation for fresh nodes
   */
  private startRotation(): void {
    this.rotationInterval = setInterval(async () => {
      await this.rotateBootstrapNodes()
    }, this.config.rotationInterval)
  }

  /**
   * Rotate bootstrap nodes to ensure freshness
   */
  private async rotateBootstrapNodes(): Promise<void> {
    // Remove 20% of least reliable nodes and discover new ones
    const sortedNodes = Array.from(this.bootstrapNodes.values()).sort((a, b) => a.reliability - b.reliability)

    const toRemove = Math.ceil(sortedNodes.length * 0.2)
    const removed = sortedNodes.slice(0, toRemove)

    for (const node of removed) {
      this.bootstrapNodes.delete(node.peerId)
    }

    logger.log("INFO", "Bootstrap", "Rotated", [removed.length, "bootstrap nodes"])

    // Discover new nodes
    await this.discoverBootstrapNodes()
  }

  /**
   * Get least reliable node
   */
  private getLeastReliableNode(): BootstrapNode | null {
    let leastReliable: BootstrapNode | null = null

    for (const node of this.bootstrapNodes.values()) {
      if (!leastReliable || node.reliability < leastReliable.reliability) {
        leastReliable = node
      }
    }

    return leastReliable
  }

  /**
   * Get bootstrap nodes
   */
  getBootstrapNodes(): BootstrapNode[] {
    return Array.from(this.bootstrapNodes.values()).filter((node) => node.verified)
  }

  /**
   * Get bootstrap node by ID
   */
  getBootstrapNode(peerId: string): BootstrapNode | undefined {
    return this.bootstrapNodes.get(peerId)
  }

  /**
   * Get bootstrap health
   */
  getHealth(): BootstrapHealth {
    const nodes = Array.from(this.bootstrapNodes.values())
    const activeNodes = nodes.filter((n) => Date.now() - n.lastSeen < 60000)

    return {
      totalNodes: nodes.length,
      activeNodes: activeNodes.length,
      averageUptime: nodes.length > 0 ? nodes.reduce((sum, n) => sum + n.uptime, 0) / nodes.length : 0,
      lastHealthCheck: Date.now(),
    }
  }

  /**
   * Connect to bootstrap network
   */
  async connectToBootstrapNetwork(): Promise<void> {
    const nodes = this.getBootstrapNodes().filter((n) => n.reliability > 50)

    logger.log("INFO", "Bootstrap", "Connecting to", [nodes.length, "bootstrap nodes..."])

    for (const node of nodes.slice(0, 5)) {
      // Connect to top 5 nodes
      try {
        await peerDiscovery.addBootstrapPeer(
          node.peerId,
          node.capabilities as Array<"relay" | "storage" | "search" | "bridge" | "validator">,
        )
      } catch (error) {
        logger.log("WARN", "Bootstrap", "Failed to connect to:", node.peerId.substring(0, 16))
      }
    }
  }

  /**
   * Shutdown bootstrap service
   */
  shutdown(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval)
    }
    if (this.rotationInterval) {
      clearInterval(this.rotationInterval)
    }
    this.bootstrapNodes.clear()
    this.isInitialized = false
    logger.log("INFO", "Bootstrap", "Service shutdown")
  }
}

export const bootstrapService = new BootstrapService()
