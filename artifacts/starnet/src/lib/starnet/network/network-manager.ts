/**
 * Network Manager - Enhanced Architecture
 * Robust P2P Network Management with Full Error Handling
 */

import { logger } from "../core/index"
import type { StarNetError } from "../core/index"

// ============================================
// TYPES
// ============================================

export interface NetworkStatus {
  connected: boolean
  peerId: string
  connectedPeers: number
  discoveredPeers: number
  networkHealth: "excellent" | "good" | "fair" | "poor" | "offline"
  uptime: number
  protocolVersion: string
  features: string[]
  lastError?: string
}

export interface NetworkEvent {
  type: "peer_connected" | "peer_disconnected" | "message_received" | "consensus_update" | "error"
  data: unknown
  timestamp: number
}

export interface PeerInfo {
  id: string
  publicKey: string
  reputation: number
  lastSeen: number
  connected: boolean
}

// ============================================
// CONSTANTS
// ============================================

const PROTOCOL_VERSION = "1.0.0-alpha"
const FEATURES = ["p2p-messaging", "encrypted-storage", "distributed-search", "consensus", "web2-bridge"]
const HEARTBEAT_INTERVAL = 30000 // 30 seconds
const PEER_TIMEOUT = 120000 // 2 minutes
const MAX_RETRIES = 3
const RETRY_DELAY = 1000 // 1 second

// ============================================
// NETWORK MANAGER
// ============================================

class NetworkManager {
  private peerId = ""
  private initialized = false
  private eventHandlers: Map<NetworkEvent["type"], ((event: NetworkEvent) => void)[]> = new Map()
  private startTime = 0
  private peers: Map<string, PeerInfo> = new Map()
  private heartbeatInterval: NodeJS.Timeout | null = null
  private lastError: string | null = null
  private retryCount = 0

  /**
   * Initialize the entire network stack with retry logic
   */
  async initialize(identityId: string): Promise<NetworkStatus> {
    if (this.initialized) {
      logger.log("DEBUG", "NetworkManager", "Already initialized, returning current status")
      return this.getStatus()
    }

    try {
      logger.log("INFO", "NetworkManager", "Starting network initialization")
      this.startTime = Date.now()
      this.peerId = identityId

      // Initialize with retry logic
      await this.initializeWithRetry()

      // Start heartbeat
      this.startHeartbeat()

      // Set up event listeners
      this.setupEventListeners()

      this.initialized = true
      this.retryCount = 0
      logger.log("INFO", "NetworkManager", "Network initialized successfully")

      return this.getStatus()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      logger.log("CRITICAL", "NetworkManager", "Failed to initialize network", error)
      throw error
    }
  }

  /**
   * Initialize with retry logic
   */
  private async initializeWithRetry(): Promise<void> {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        logger.log("DEBUG", "NetworkManager", `Initialization attempt ${attempt + 1}/${MAX_RETRIES}`)

        // Initialize core components
        await this.initializePeerDiscovery()
        await this.initializeRouting()
        await this.initializeConsensus()
        await this.initializeStorage()

        logger.log("INFO", "NetworkManager", "All components initialized successfully")
        return
      } catch (error) {
        logger.log("WARN", "NetworkManager", `Initialization attempt ${attempt + 1} failed`, error)

        if (attempt < MAX_RETRIES - 1) {
          await this.delay(RETRY_DELAY * (attempt + 1))
        } else {
          throw error
        }
      }
    }
  }

  /**
   * Initialize peer discovery
   */
  private async initializePeerDiscovery(): Promise<void> {
    try {
      logger.log("DEBUG", "NetworkManager", "Initializing peer discovery")
      // Simulate peer discovery
      logger.log("DEBUG", "NetworkManager", "Peer discovery initialized")
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Failed to initialize peer discovery", error)
      throw error
    }
  }

  /**
   * Initialize routing
   */
  private async initializeRouting(): Promise<void> {
    try {
      logger.log("DEBUG", "NetworkManager", "Initializing routing")
      // Simulate routing initialization
      logger.log("DEBUG", "NetworkManager", "Routing initialized")
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Failed to initialize routing", error)
      throw error
    }
  }

  /**
   * Initialize consensus
   */
  private async initializeConsensus(): Promise<void> {
    try {
      logger.log("DEBUG", "NetworkManager", "Initializing consensus engine")
      // Simulate consensus initialization
      logger.log("DEBUG", "NetworkManager", "Consensus engine initialized")
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Failed to initialize consensus", error)
      throw error
    }
  }

  /**
   * Initialize storage
   */
  private async initializeStorage(): Promise<void> {
    try {
      logger.log("DEBUG", "NetworkManager", "Initializing distributed storage")
      // Simulate storage initialization
      logger.log("DEBUG", "NetworkManager", "Distributed storage initialized")
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Failed to initialize storage", error)
      throw error
    }
  }

  /**
   * Start heartbeat for peer monitoring
   */
  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      try {
        this.checkPeerHealth()
      } catch (error) {
        logger.log("WARN", "NetworkManager", "Heartbeat check failed", error)
      }
    }, HEARTBEAT_INTERVAL)

    logger.log("DEBUG", "NetworkManager", "Heartbeat started")
  }

  /**
   * Check peer health and remove dead peers
   */
  private checkPeerHealth(): void {
    const now = Date.now()
    const deadPeers: string[] = []

    this.peers.forEach((peer, peerId) => {
      if (now - peer.lastSeen > PEER_TIMEOUT) {
        deadPeers.push(peerId)
        this.emitEvent({
          type: "peer_disconnected",
          data: { peerId },
          timestamp: now,
        })
      }
    })

    deadPeers.forEach((peerId) => {
      this.peers.delete(peerId)
      logger.log("DEBUG", "NetworkManager", `Removed dead peer: ${peerId}`)
    })
  }

  /**
   * Get current network status
   */
  getStatus(): NetworkStatus {
    const uptime = this.initialized ? Date.now() - this.startTime : 0
    const connectedPeers = Array.from(this.peers.values()).filter((p) => p.connected).length

    return {
      connected: this.initialized,
      peerId: this.peerId,
      connectedPeers,
      discoveredPeers: this.peers.size,
      networkHealth: this.getNetworkHealth(connectedPeers),
      uptime,
      protocolVersion: PROTOCOL_VERSION,
      features: FEATURES,
      lastError: this.lastError || undefined,
    }
  }

  /**
   * Determine network health based on connected peers
   */
  private getNetworkHealth(connectedPeers: number): "excellent" | "good" | "fair" | "poor" | "offline" {
    if (!this.initialized) return "offline"
    if (connectedPeers >= 10) return "excellent"
    if (connectedPeers >= 5) return "good"
    if (connectedPeers >= 1) return "fair"
    return "poor"
  }

  /**
   * Register event handler
   */
  on(type: NetworkEvent["type"], handler: (event: NetworkEvent) => void): void {
    if (!this.eventHandlers.has(type)) {
      this.eventHandlers.set(type, [])
    }
    this.eventHandlers.get(type)!.push(handler)
    logger.log("DEBUG", "NetworkManager", `Registered handler for ${type}`)
  }

  /**
   * Emit event
   */
  private emitEvent(event: NetworkEvent): void {
    const handlers = this.eventHandlers.get(event.type) || []
    handlers.forEach((handler) => {
      try {
        handler(event)
      } catch (error) {
        logger.log("ERROR", "NetworkManager", `Event handler error for ${event.type}`, error)
      }
    })
  }

  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    logger.log("DEBUG", "NetworkManager", "Setting up event listeners")
    // Event listeners will be registered by consumers
  }

  /**
   * Add a peer to the network
   */
  addPeer(peerId: string, publicKey: string, reputation: number = 50): void {
    try {
      this.peers.set(peerId, {
        id: peerId,
        publicKey,
        reputation,
        lastSeen: Date.now(),
        connected: true,
      })

      this.emitEvent({
        type: "peer_connected",
        data: { peerId, publicKey },
        timestamp: Date.now(),
      })

      logger.log("INFO", "NetworkManager", `Peer added: ${peerId}`)
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Failed to add peer", error)
    }
  }

  /**
   * Get peer info
   */
  getPeer(peerId: string): PeerInfo | null {
    return this.peers.get(peerId) || null
  }

  /**
   * Get all peers
   */
  getAllPeers(): PeerInfo[] {
    return Array.from(this.peers.values())
  }

  /**
   * Shutdown network
   */
  async shutdown(): Promise<void> {
    try {
      logger.log("INFO", "NetworkManager", "Shutting down network")

      if (this.heartbeatInterval) {
        clearInterval(this.heartbeatInterval)
      }

      this.peers.clear()
      this.eventHandlers.clear()
      this.initialized = false

      logger.log("INFO", "NetworkManager", "Network shutdown complete")
    } catch (error) {
      logger.log("ERROR", "NetworkManager", "Error during shutdown", error)
    }
  }

  /**
   * Utility: delay function
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

export const networkManager = new NetworkManager()
