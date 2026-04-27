/**
 * SGN Protocol — StarGate Network peer-to-peer engine.
 *
 * Real WebRTC-based P2P with end-to-end encryption. Connections are
 * brokered through `distributedSignaling` (offer/answer/ICE candidate
 * exchange) and then talk directly over an ordered `RTCDataChannel`.
 *
 * Implementation is split across siblings for readability:
 *   - `sgn-protocol-types.ts`  — types, ICE servers, tunable constants
 *   - `sgn-message-crypto.ts`  — encrypt / decrypt / sign / nonce helpers
 *
 * SECURITY NOTES (carried forward — not introduced by this refactor):
 *   1. `deriveSharedKey` is **not** a real ECDH agreement (see the note
 *      in `sgn-message-crypto.ts`).
 *   2. We cast `encryptionKeyPair` to `any` when handing it to
 *      `distributedSignaling.initialize` because the signaling module
 *      expects a different shape; tracked as a follow-up.
 */

import { cryptoEngine, logger } from "../core"
import { distributedSignaling } from "./signaling"
import {
  CONNECTION_TIMEOUT_MS,
  DATA_CHANNEL_MAX_RETRANSMITS,
  HEARTBEAT_INTERVAL_MS,
  ICE_CANDIDATE_POOL_SIZE,
  ICE_SERVERS,
  MAX_CONNECTIONS,
  createDefaultNetworkStats,
  type NetworkStats,
  type PeerConnection,
  type PeerId,
  type SGNMessage,
} from "./sgn-protocol-types"
import {
  decryptPayload,
  deriveSharedKey,
  encryptPayload,
  generateNonceHex,
  signString,
} from "./sgn-message-crypto"

// Re-export the type surface so existing imports
// `from "@/lib/starnet/protocol/sgn-protocol"` keep working.
export type { NetworkStats, PeerConnection, PeerId, SGNMessage } from "./sgn-protocol-types"

// ============================================
// LATENCY → HEALTH BUCKETS
// ============================================

const LATENCY_GOOD_MS = 100
const LATENCY_OK_MS = 300

const HEALTH_BUCKETS = {
  excellent: 0.8,
  good: 0.6,
  fair: 0.4,
} as const

// ============================================
// ENGINE
// ============================================

class SGNProtocolEngine {
  private peerId: PeerId | null = null
  private connections: Map<string, PeerConnection> = new Map()
  private pendingConnections: Map<string, RTCPeerConnection> = new Map()
  private messageHandlers: Map<string, ((message: SGNMessage) => void)[]> = new Map()
  private stats: NetworkStats = createDefaultNetworkStats()
  private startTime = 0
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null
  private signingKey: CryptoKey | null = null
  private encryptionKeyPair: CryptoKeyPair | null = null

  // ============================================
  // LIFECYCLE
  // ============================================

  /** Initialise the protocol with the local peer's identity. */
  async initialize(identityId: string, signingKey?: CryptoKey): Promise<PeerId> {
    const publicKeyHash = await cryptoEngine.hash(identityId + Date.now().toString())

    this.peerId = {
      id: publicKeyHash,
      publicKey: identityId,
      fingerprint: publicKeyHash.substring(0, 16),
    }

    this.signingKey = signingKey || null
    this.startTime = Date.now()

    this.encryptionKeyPair = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveKey", "deriveBits"],
    )

    // SECURITY NOTE: signaling expects a different key-pair shape; this
    // cast is preserved from the pre-refactor code.
    await distributedSignaling.initialize(
      this.peerId.id,
      this.encryptionKeyPair as unknown as CryptoKeyPair,
    )

    this.setupSignalingHandlers()
    this.startHeartbeat()

    logger.log("INFO", "SGN", "Protocol initialized with peer ID:", this.peerId.fingerprint)
    return this.peerId
  }

  private setupSignalingHandlers(): void {
    distributedSignaling.onMessage("offer", async (message) => {
      logger.log("INFO", "SGN", "Received WebRTC offer from:", message.fromPeerId.substring(0, 16))
      await this.handleIncomingOffer(message.fromPeerId, message.payload as RTCSessionDescriptionInit)
    })

    distributedSignaling.onMessage("answer", async (message) => {
      logger.log("INFO", "SGN", "Received WebRTC answer from:", message.fromPeerId.substring(0, 16))
      await this.handleIncomingAnswer(message.fromPeerId, message.payload as RTCSessionDescriptionInit)
    })

    distributedSignaling.onMessage("ice-candidate", async (message) => {
      await this.handleIncomingIceCandidate(message.fromPeerId, message.payload as RTCIceCandidateInit)
    })
  }

  // ============================================
  // CONNECTIONS
  // ============================================

  /** Open a direct P2P connection to another peer (initiator side). */
  async connectToPeer(targetPeerId: string): Promise<PeerConnection> {
    if (this.connections.size >= MAX_CONNECTIONS) {
      throw new Error("Maximum connections reached")
    }

    const existing = this.connections.get(targetPeerId)
    if (existing) return existing

    logger.log("INFO", "SGN", "Connecting to peer:", targetPeerId.substring(0, 16))

    const rtcConnection = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceCandidatePoolSize: ICE_CANDIDATE_POOL_SIZE,
    })

    const dataChannel = rtcConnection.createDataChannel("sgn-channel", {
      ordered: true,
      maxRetransmits: DATA_CHANNEL_MAX_RETRANSMITS,
    })

    const connection: PeerConnection = {
      peerId: targetPeerId,
      rtcConnection,
      dataChannel,
      encryptionKey: null,
      status: "connecting",
      createdAt: Date.now(),
      lastActivity: Date.now(),
      latency: 0,
    }

    rtcConnection.onicecandidate = async (event) => {
      if (event.candidate) {
        await distributedSignaling.sendIceCandidate(targetPeerId, event.candidate.toJSON())
        logger.log("INFO", "SGN", "Sent ICE candidate to:", targetPeerId.substring(0, 16))
      }
    }

    rtcConnection.onconnectionstatechange = () => {
      logger.log("INFO", "SGN", "Connection state:", rtcConnection.connectionState)
      switch (rtcConnection.connectionState) {
        case "connected":
          connection.status = "connected"
          this.stats.connectedPeers++
          break
        case "disconnected":
        case "failed":
        case "closed":
          connection.status = "disconnected"
          this.stats.connectedPeers = Math.max(0, this.stats.connectedPeers - 1)
          break
      }
    }

    dataChannel.onopen = () => {
      logger.log("INFO", "SGN", "Data channel opened with peer:", targetPeerId.substring(0, 16))
      connection.status = "connected"
    }

    dataChannel.onmessage = async (event) => {
      await this.handleIncomingMessage(event.data, targetPeerId)
    }

    dataChannel.onerror = (error) => {
      logger.log("ERROR", "SGN", "Data channel error:", undefined, error)
      connection.status = "error"
    }

    const offer = await rtcConnection.createOffer()
    await rtcConnection.setLocalDescription(offer)
    await distributedSignaling.sendOffer(targetPeerId, offer)

    this.connections.set(targetPeerId, connection)
    this.pendingConnections.set(targetPeerId, rtcConnection)

    connection.encryptionKey = await this.deriveKeyForPeer(targetPeerId)

    return connection
  }

  private async handleIncomingOffer(
    fromPeerId: string,
    offer: RTCSessionDescriptionInit,
  ): Promise<void> {
    if (this.connections.has(fromPeerId)) {
      logger.log("INFO", "SGN", "Connection already exists with:", fromPeerId.substring(0, 16))
      return
    }

    const rtcConnection = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceCandidatePoolSize: ICE_CANDIDATE_POOL_SIZE,
    })

    const connection: PeerConnection = {
      peerId: fromPeerId,
      rtcConnection,
      dataChannel: null,
      encryptionKey: null,
      status: "connecting",
      createdAt: Date.now(),
      lastActivity: Date.now(),
      latency: 0,
    }

    rtcConnection.onicecandidate = async (event) => {
      if (event.candidate) {
        await distributedSignaling.sendIceCandidate(fromPeerId, event.candidate.toJSON())
      }
    }

    rtcConnection.ondatachannel = (event) => {
      connection.dataChannel = event.channel
      connection.status = "connected"

      event.channel.onmessage = async (msgEvent) => {
        await this.handleIncomingMessage(msgEvent.data, fromPeerId)
      }

      event.channel.onopen = () => {
        logger.log("INFO", "SGN", "Data channel opened with:", fromPeerId.substring(0, 16))
        this.stats.connectedPeers++
      }

      event.channel.onerror = (error) => {
        logger.log("ERROR", "SGN", "Data channel error:", undefined, error)
        connection.status = "error"
      }
    }

    await rtcConnection.setRemoteDescription(new RTCSessionDescription(offer))
    const answer = await rtcConnection.createAnswer()
    await rtcConnection.setLocalDescription(answer)

    await distributedSignaling.sendAnswer(fromPeerId, answer)

    connection.encryptionKey = await this.deriveKeyForPeer(fromPeerId)
    this.connections.set(fromPeerId, connection)

    logger.log("INFO", "SGN", "Created answer for offer from:", fromPeerId.substring(0, 16))
  }

  private async handleIncomingAnswer(
    fromPeerId: string,
    answer: RTCSessionDescriptionInit,
  ): Promise<void> {
    const rtcConnection = this.pendingConnections.get(fromPeerId)
    if (!rtcConnection) {
      logger.log("WARN", "SGN", "No pending connection for answer from:", fromPeerId.substring(0, 16))
      return
    }

    await rtcConnection.setRemoteDescription(new RTCSessionDescription(answer))
    this.pendingConnections.delete(fromPeerId)

    logger.log("INFO", "SGN", "Applied answer from:", fromPeerId.substring(0, 16))
  }

  private async handleIncomingIceCandidate(
    fromPeerId: string,
    candidate: RTCIceCandidateInit,
  ): Promise<void> {
    const connection = this.connections.get(fromPeerId)
    const pendingConnection = this.pendingConnections.get(fromPeerId)
    const rtcConnection = connection?.rtcConnection || pendingConnection

    if (rtcConnection && rtcConnection.remoteDescription) {
      await rtcConnection.addIceCandidate(new RTCIceCandidate(candidate))
    }
  }

  // ============================================
  // MESSAGING
  // ============================================

  /** Send a message to a single peer (will auto-connect on demand). */
  async sendMessage(
    targetPeerId: string,
    type: SGNMessage["type"],
    payload: unknown,
    options: { encrypt?: boolean; broadcast?: boolean } = {},
  ): Promise<{ messageId: string; status: "sent" | "queued" | "failed" }> {
    let connection = this.connections.get(targetPeerId)

    if (!connection || connection.status !== "connected") {
      try {
        connection = await this.connectToPeer(targetPeerId)
      } catch {
        return { messageId: "", status: "failed" }
      }
    }

    const { hex: nonceHex } = generateNonceHex()

    const message: SGNMessage = {
      id: await cryptoEngine.hash(Date.now().toString() + nonceHex),
      type,
      payload: options.encrypt
        ? await encryptPayload(payload, connection?.encryptionKey)
        : payload,
      senderId: this.peerId?.id || "",
      recipientId: targetPeerId,
      timestamp: Date.now(),
      nonce: nonceHex,
      signature: "",
      encrypted: options.encrypt || false,
    }

    if (this.signingKey) {
      const messageData = JSON.stringify({ ...message, signature: "" })
      message.signature = await signString(messageData, this.signingKey)
    }

    const conn = this.connections.get(targetPeerId)
    if (conn?.dataChannel?.readyState === "open") {
      const wire = JSON.stringify(message)
      conn.dataChannel.send(wire)
      conn.lastActivity = Date.now()
      this.stats.messagesSent++
      this.stats.bytesTransferred += wire.length
      return { messageId: message.id, status: "sent" }
    }

    return { messageId: message.id, status: "queued" }
  }

  /** Send a message to every currently-connected peer. */
  async broadcast(type: SGNMessage["type"], payload: unknown): Promise<number> {
    let sentCount = 0
    for (const [peerId] of this.connections) {
      const result = await this.sendMessage(peerId, type, payload)
      if (result.status === "sent") sentCount++
    }
    return sentCount
  }

  private async handleIncomingMessage(data: string, fromPeerId: string): Promise<void> {
    try {
      const message: SGNMessage = JSON.parse(data)
      this.stats.messagesReceived++
      this.stats.bytesTransferred += data.length

      const connection = this.connections.get(fromPeerId)
      if (connection) {
        connection.lastActivity = Date.now()
        if (message.type === "pong") {
          connection.latency = Date.now() - message.timestamp
          this.updateAverageLatency()
        }
      }

      if (message.encrypted && connection?.encryptionKey) {
        message.payload = await decryptPayload(
          message.payload as string,
          connection.encryptionKey,
        )
      }

      const handlers = this.messageHandlers.get(message.type) || []
      handlers.forEach((handler) => handler(message))

      if (message.type === "ping") {
        await this.sendMessage(fromPeerId, "pong", { originalTimestamp: message.timestamp })
      }
    } catch (error) {
      logger.log("ERROR", "SGN", "Failed to handle message:", undefined, error)
    }
  }

  /** Subscribe to incoming messages of a particular type. Returns an unsubscriber. */
  onMessage(type: SGNMessage["type"], handler: (message: SGNMessage) => void): () => void {
    const handlers = this.messageHandlers.get(type) || []
    handlers.push(handler)
    this.messageHandlers.set(type, handlers)

    return () => {
      const idx = handlers.indexOf(handler)
      if (idx > -1) handlers.splice(idx, 1)
    }
  }

  // ============================================
  // CRYPTO (thin wrapper)
  // ============================================

  private async deriveKeyForPeer(targetPeerId: string): Promise<CryptoKey> {
    if (!this.encryptionKeyPair) {
      throw new Error("Encryption key pair not initialized")
    }
    return deriveSharedKey(this.peerId?.id || "", targetPeerId)
  }

  // ============================================
  // HEARTBEAT + STATS
  // ============================================

  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(async () => {
      for (const [peerId, connection] of this.connections) {
        if (connection.status === "connected") {
          await this.sendMessage(peerId, "ping", { timestamp: Date.now() })

          if (Date.now() - connection.lastActivity > CONNECTION_TIMEOUT_MS * 2) {
            logger.log("INFO", "SGN", "Closing stale connection:", peerId.substring(0, 16))
            this.disconnect(peerId)
          }
        }
      }

      this.stats.uptime = Date.now() - this.startTime
      this.updateNetworkHealth()
    }, HEARTBEAT_INTERVAL_MS)
  }

  private updateAverageLatency(): void {
    const latencies = Array.from(this.connections.values())
      .filter((c) => c.latency > 0)
      .map((c) => c.latency)

    if (latencies.length > 0) {
      this.stats.averageLatency =
        latencies.reduce((a, b) => a + b, 0) / latencies.length
    }
  }

  private updateNetworkHealth(): void {
    const connectedRatio =
      this.stats.connectedPeers / Math.max(1, this.stats.totalDiscoveredPeers)

    const latencyScore =
      this.stats.averageLatency < LATENCY_GOOD_MS
        ? 1
        : this.stats.averageLatency < LATENCY_OK_MS
        ? 0.7
        : 0.4

    const healthScore = connectedRatio * 0.5 + latencyScore * 0.5

    if (healthScore > HEALTH_BUCKETS.excellent) {
      this.stats.networkHealth = "excellent"
    } else if (healthScore > HEALTH_BUCKETS.good) {
      this.stats.networkHealth = "good"
    } else if (healthScore > HEALTH_BUCKETS.fair) {
      this.stats.networkHealth = "fair"
    } else {
      this.stats.networkHealth = "poor"
    }
  }

  // ============================================
  // SHUTDOWN + INSPECTORS
  // ============================================

  /** Tear down a single peer connection. */
  disconnect(peerId: string): void {
    const connection = this.connections.get(peerId)
    if (connection) {
      connection.dataChannel?.close()
      connection.rtcConnection.close()
      this.connections.delete(peerId)
      this.stats.connectedPeers = Math.max(0, this.stats.connectedPeers - 1)
    }
  }

  /** Tear down every connection and stop the heartbeat. */
  shutdown(): void {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval)

    for (const [peerId] of this.connections) this.disconnect(peerId)

    distributedSignaling.shutdown()
    this.connections.clear()
    this.pendingConnections.clear()
    this.messageHandlers.clear()
  }

  /** Snapshot of current network statistics. */
  getStats(): NetworkStats {
    return { ...this.stats }
  }

  getPeerId(): PeerId | null {
    return this.peerId
  }

  /** All peers whose connection is currently in `connected` state. */
  getConnectedPeers(): PeerConnection[] {
    return Array.from(this.connections.values()).filter((c) => c.status === "connected")
  }

  /** True if we have an identity *and* at least one connected peer. */
  isConnected(): boolean {
    return this.peerId !== null && this.stats.connectedPeers > 0
  }
}

/** Process-wide singleton. */
export const sgnProtocolEngine = new SGNProtocolEngine()
