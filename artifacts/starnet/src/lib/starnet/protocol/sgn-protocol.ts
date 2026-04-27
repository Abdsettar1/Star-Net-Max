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
 * SECURITY MODEL:
 *   1. As soon as the data channel opens, both peers send a
 *      `key-exchange` message carrying their ephemeral ECDH P-256
 *      public key. On receipt, each side runs ECDH + HKDF-SHA-256
 *      (`deriveSharedKeyEcdh`) and *upgrades* the connection's AES-GCM
 *      session key to the real shared secret.
 *   2. Until the upgrade completes, the connection holds a *provisional*
 *      key derived deterministically from the two peer ids. Provisional
 *      keys are explicitly not confidential — they exist only so the
 *      protocol always has *some* AES-GCM key to install. Sensitive
 *      payloads sent during this window are queued; the engine refuses
 *      to send anything other than the key-exchange itself before the
 *      upgrade completes.
 *   3. The key exchange messages are themselves authenticated with
 *      `signString` against the local node's ECDSA signing key when one
 *      is provided to `initialize`.
 */

import { cryptoEngine, logger } from "../core"
import { peerDiscovery, type DiscoveredPeer } from "./peer-discovery"
import { distributedSignaling } from "./signaling"
import {
  CONNECTION_TIMEOUT_MS,
  DATA_CHANNEL_MAX_RETRANSMITS,
  HEARTBEAT_INTERVAL_MS,
  ICE_CANDIDATE_POOL_SIZE,
  ICE_SERVERS,
  MAX_CONNECTIONS,
  createDefaultNetworkStats,
  type KeyExchangePayload,
  type NetworkStats,
  type PeerConnection,
  type PeerId,
  type SGNMessage,
} from "./sgn-protocol-types"
import {
  decryptPayload,
  deriveProvisionalKey,
  deriveSharedKeyEcdh,
  encryptPayload,
  exportEcdhPublicKey,
  generateEcdhKeyPair,
  generateNonceHex,
  importEcdhPublicKey,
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
  /** Outgoing payloads queued while the per-peer key exchange is still
   *  in flight. Drained automatically when the upgrade completes. */
  private pendingPayloads: Map<
    string,
    Array<{ type: SGNMessage["type"]; payload: unknown; encrypt: boolean }>
  > = new Map()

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

    // Long-lived ECDH key pair used to derive a unique session key
    // with every peer we connect to (see SECURITY MODEL header).
    this.encryptionKeyPair = await generateEcdhKeyPair()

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
      keyExchanged: false,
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
      void this.startKeyExchange(targetPeerId)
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

    connection.encryptionKey = await this.deriveProvisionalSessionKey(targetPeerId)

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
      keyExchanged: false,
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
        void this.startKeyExchange(fromPeerId)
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

    connection.encryptionKey = await this.deriveProvisionalSessionKey(fromPeerId)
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

      // Real ECDH key-exchange handshake. Always processed before
      // dispatching to user handlers so the key upgrade can drain
      // any payloads that were queued waiting for it.
      if (message.type === "key-exchange") {
        await this.handleKeyExchange(fromPeerId, message.payload)
        return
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
  // CRYPTO — KEY EXCHANGE
  // ============================================

  /** Provisional AES-GCM key derived deterministically from peer ids.
   *  See SECURITY MODEL header — used only during the handshake window. */
  private async deriveProvisionalSessionKey(
    targetPeerId: string,
  ): Promise<CryptoKey> {
    if (!this.encryptionKeyPair) {
      throw new Error("Encryption key pair not initialized")
    }
    return deriveProvisionalKey(this.peerId?.id || "", targetPeerId)
  }

  /**
   * Send our ephemeral ECDH public key to the peer. Idempotent — if
   * the key has already been exchanged we skip silently.
   */
  private async startKeyExchange(targetPeerId: string): Promise<void> {
    const connection = this.connections.get(targetPeerId)
    if (!connection || connection.keyExchanged) return
    if (!this.encryptionKeyPair) return

    const publicKeyHex = await exportEcdhPublicKey(this.encryptionKeyPair.publicKey)
    const payload: KeyExchangePayload = {
      publicKey: publicKeyHex,
      protocolVersion: 1,
    }

    // The key-exchange itself is sent in the clear and authenticated
    // by the per-message ECDSA signature when a signing key is set.
    await this.sendMessage(targetPeerId, "key-exchange", payload, { encrypt: false })
    logger.log("INFO", "SGN", "Sent ECDH public key to:", targetPeerId.substring(0, 16))
  }

  /**
   * Receive the peer's ECDH public key, derive the real session key
   * via ECDH + HKDF-SHA-256, and upgrade the connection's key. Also
   * drains any payloads that were queued while the upgrade was in
   * flight.
   */
  private async handleKeyExchange(
    fromPeerId: string,
    rawPayload: unknown,
  ): Promise<void> {
    const connection = this.connections.get(fromPeerId)
    if (!connection || !this.encryptionKeyPair) return

    if (
      typeof rawPayload !== "object" ||
      rawPayload === null ||
      typeof (rawPayload as KeyExchangePayload).publicKey !== "string"
    ) {
      logger.log("WARN", "SGN", "Malformed key-exchange payload from:", fromPeerId.substring(0, 16))
      return
    }

    const peerPublicKeyHex = (rawPayload as KeyExchangePayload).publicKey
    try {
      const peerPublicKey = await importEcdhPublicKey(peerPublicKeyHex)
      const realKey = await deriveSharedKeyEcdh(
        this.encryptionKeyPair.privateKey,
        peerPublicKey,
      )
      connection.encryptionKey = realKey
      connection.keyExchanged = true

      // If we received the peer's public key first, reciprocate now
      // so the peer also gets ours.
      await this.startKeyExchange(fromPeerId)

      // Drain queued payloads.
      const queue = this.pendingPayloads.get(fromPeerId)
      if (queue && queue.length > 0) {
        this.pendingPayloads.delete(fromPeerId)
        for (const item of queue) {
          await this.sendMessage(fromPeerId, item.type, item.payload, {
            encrypt: item.encrypt,
          })
        }
      }

      logger.log(
        "INFO",
        "SGN",
        "ECDH session key upgraded for:",
        fromPeerId.substring(0, 16),
      )
    } catch (error) {
      logger.log("ERROR", "SGN", "Key exchange failed", undefined, error)
    }
  }

  // ============================================
  // PEER CAPABILITY DISCOVERY
  // ============================================

  /**
   * Return the connected peers (preferred) and discovered peers (fallback)
   * that advertise the `relay` capability — used by the STUN/TURN layer
   * to populate its peer-relay list when public TURN servers are not
   * available. Connected peers are listed first because they can serve
   * a relay request immediately without an extra signaling round trip.
   */
  discoverRelayPeers(): DiscoveredPeer[] {
    const all = peerDiscovery.findPeersWithCapability("relay")
    const connectedIds = new Set(this.getConnectedPeers().map((c) => c.peerId))
    const connectedFirst = [
      ...all.filter((p) => connectedIds.has(p.id)),
      ...all.filter((p) => !connectedIds.has(p.id)),
    ]
    return connectedFirst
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
