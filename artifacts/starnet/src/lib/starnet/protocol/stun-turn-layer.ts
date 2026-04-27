import { logger } from "../core"
/**
 * Hybrid STUN/TURN Signaling Layer
 * Enables WebRTC connections behind NAT and firewalls
 */

import { cryptoEngine } from "../core"
import { sgnProtocolEngine } from "./sgn-protocol"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface STUNServer {
  urls: string
  username?: string
  credential?: string
}

export interface TURNServer {
  urls: string[]
  username: string
  credential: string
  credentialType?: "password" | "oauth"
}

export interface ICEServer {
  urls: string | string[]
  username?: string
  credential?: string
  credentialType?: "password" | "oauth"
}

export interface NATType {
  type: "open" | "moderate" | "strict" | "symmetric" | "unknown"
  requiresRelay: boolean
  canDirectConnect: boolean
}

export interface ConnectionAttempt {
  peerId: string
  natType: NATType
  stunSuccess: boolean
  turnUsed: boolean
  latency: number
  timestamp: number
}

// ═══════════════════════════════════════════════════════════════
// STUN/TURN LAYER
// ═══════════════════════════════════════════════════════════════

class STUNTURNLayer {
  private iceServers: ICEServer[] = []
  private natType: NATType = {
    type: "unknown",
    requiresRelay: false,
    canDirectConnect: true,
  }
  private connectionAttempts: Map<string, ConnectionAttempt> = new Map()
  private initialized = false

  private publicSTUNServers: string[] = [
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    "stun:stun2.l.google.com:19302",
    "stun:stun3.l.google.com:19302",
    "stun:stun4.l.google.com:19302",
  ]

  private peerRelayEnabled = true

  /**
   * Initialize STUN/TURN layer
   */
  async initialize(): Promise<void> {
    if (this.initialized) return

    logger.log("INFO", "STUN/TURN", "Initializing...")

    for (const stunUrl of this.publicSTUNServers) {
      this.iceServers.push({ urls: stunUrl })
    }

    await this.detectNATType()

    if (this.natType.requiresRelay) {
      await this.discoverPeerRelays()
    }

    this.initialized = true
    logger.log("INFO", "STUN/TURN", "Initialized with NAT type:", this.natType.type)
  }

  /**
   * Detect NAT type using STUN
   */
  private async detectNATType(): Promise<void> {
    try {
      const pc = new RTCPeerConnection({ iceServers: this.iceServers })

      // Collect ICE candidates
      const candidates: RTCIceCandidate[] = []

      await new Promise<void>((resolve) => {
        pc.onicecandidate = (event) => {
          if (event.candidate) {
            candidates.push(event.candidate)
          } else {
            resolve() // ICE gathering complete
          }
        }

        // Create offer to trigger ICE gathering
        pc.createOffer({ offerToReceiveAudio: true })
          .then((offer) => pc.setLocalDescription(offer))
          .catch((error) => logger.log("ERROR", "STUN/TURN", "Failed to create offer:", undefined, error))

        // Timeout after 10 seconds
        setTimeout(() => resolve(), 10000)
      })

      pc.close()

      this.analyzeNATType(candidates)
    } catch (error) {
      logger.log("ERROR", "STUN/TURN", "NAT detection failed:", undefined, error)
      this.natType = {
        type: "unknown",
        requiresRelay: true, // Assume worst case
        canDirectConnect: false,
      }
    }
  }

  /**
   * Analyze ICE candidates to determine NAT type
   */
  private analyzeNATType(candidates: RTCIceCandidate[]): void {
    let hasHost = false
    let hasSrflx = false // Server reflexive (STUN)
    let hasRelay = false

    for (const candidate of candidates) {
      if (candidate.type === "host") hasHost = true
      else if (candidate.type === "srflx") hasSrflx = true
      else if (candidate.type === "relay") hasRelay = true
    }

    if (hasHost && hasSrflx) {
      this.natType = {
        type: "moderate",
        requiresRelay: false,
        canDirectConnect: true,
      }
    } else if (hasSrflx && !hasHost) {
      this.natType = {
        type: "strict",
        requiresRelay: true,
        canDirectConnect: false,
      }
    } else if (hasRelay) {
      this.natType = {
        type: "symmetric",
        requiresRelay: true,
        canDirectConnect: false,
      }
    } else if (hasHost && !hasSrflx) {
      this.natType = {
        type: "open",
        requiresRelay: false,
        canDirectConnect: true,
      }
    } else {
      this.natType = {
        type: "unknown",
        requiresRelay: true,
        canDirectConnect: false,
      }
    }

    logger.log("INFO", "STUN/TURN", "Detected NAT type:", this.natType.type)
  }

  /**
   * Discover peer-based TURN relays (decentralized TURN).
   *
   * Asks the SGN engine for peers that advertise the `relay` capability
   * in their peer-discovery announcement, and registers up to the top 3
   * as `turn:peer:<peerId>` ICE servers. The credential is a HMAC-style
   * hash of `peerId:timestamp` so each session is unique.
   *
   * If no relay-capable peers are known yet (early-network case) we
   * silently fall back to the public STUN servers already installed by
   * `initialize()`.
   */
  private async discoverPeerRelays(): Promise<void> {
    if (!this.peerRelayEnabled) return

    try {
      const relayPeers = sgnProtocolEngine.discoverRelayPeers()
      if (relayPeers.length === 0) {
        logger.log(
          "INFO",
          "STUN/TURN",
          "No peer relays advertised yet — using public STUN servers only",
        )
        return
      }

      const topPeers = relayPeers.slice(0, 3)
      for (const peer of topPeers) {
        this.iceServers.push({
          urls: `turn:peer:${peer.id}`,
          username: "starnet-relay",
          credential: await this.generateRelayCredential(peer.id),
        })
      }

      logger.log(
        "INFO",
        "STUN/TURN",
        `Registered ${topPeers.length} peer relay(s) from SGN discovery`,
      )
    } catch (error) {
      logger.log("ERROR", "STUN/TURN", "Failed to discover peer relays:", undefined, error)
    }
  }

  /**
   * Generate credential for peer relay
   */
  private async generateRelayCredential(peerId: string): Promise<string> {
    const timestamp = Date.now()
    const data = `${peerId}:${timestamp}`
    return await cryptoEngine.hash(data)
  }

  /**
   * Get ICE servers configuration for WebRTC
   */
  getICEServers(): RTCIceServer[] {
    return this.iceServers.map((server) => ({
      urls: server.urls,
      username: server.username,
      credential: server.credential,
    }))
  }

  /**
   * Create WebRTC connection with optimal ICE configuration
   */
  async createConnection(remotePeerId: string): Promise<RTCPeerConnection> {
    const config: RTCConfiguration = {
      iceServers: this.getICEServers(),
      iceTransportPolicy: this.natType.requiresRelay ? "relay" : "all",
      iceCandidatePoolSize: 10, // Pre-gather candidates
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    }

    const pc = new RTCPeerConnection(config)

    const attempt: ConnectionAttempt = {
      peerId: remotePeerId,
      natType: this.natType,
      stunSuccess: false,
      turnUsed: false,
      latency: 0,
      timestamp: Date.now(),
    }

    // Monitor ICE candidate types
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        if (event.candidate.type === "srflx") attempt.stunSuccess = true
        if (event.candidate.type === "relay") attempt.turnUsed = true
      }
    }

    // Monitor connection state
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        attempt.latency = Date.now() - attempt.timestamp
        this.connectionAttempts.set(remotePeerId, attempt)
        logger.log("INFO", "STUN/TURN", "Connection established:", {
          peerId: remotePeerId.substring(0, 16),
          stunSuccess: attempt.stunSuccess,
          turnUsed: attempt.turnUsed,
          latency: attempt.latency,
        })
      }
    }

    return pc
  }

  /**
   * Get connection statistics
   */
  getConnectionStats(peerId: string): ConnectionAttempt | undefined {
    return this.connectionAttempts.get(peerId)
  }

  /**
   * Get NAT type
   */
  getNATType(): NATType {
    return { ...this.natType }
  }

  /**
   * Get overall statistics
   */
  getStats(): {
    natType: NATType
    iceServersCount: number
    successfulConnections: number
    stunSuccessRate: number
    turnUsageRate: number
    averageLatency: number
  } {
    const attempts = Array.from(this.connectionAttempts.values())
    const successfulAttempts = attempts.filter((a) => a.stunSuccess || a.turnUsed)

    return {
      natType: this.natType,
      iceServersCount: this.iceServers.length,
      successfulConnections: successfulAttempts.length,
      stunSuccessRate: attempts.length > 0 ? (attempts.filter((a) => a.stunSuccess).length / attempts.length) * 100 : 0,
      turnUsageRate: attempts.length > 0 ? (attempts.filter((a) => a.turnUsed).length / attempts.length) * 100 : 0,
      averageLatency:
        successfulAttempts.length > 0
          ? successfulAttempts.reduce((sum, a) => sum + a.latency, 0) / successfulAttempts.length
          : 0,
    }
  }

  /**
   * Shutdown STUN/TURN layer
   */
  shutdown(): void {
    this.iceServers = []
    this.connectionAttempts.clear()
    this.initialized = false
    logger.log("INFO", "STUN/TURN", "Shutdown complete")
  }
}

export const stunTurnLayer = new STUNTURNLayer()
