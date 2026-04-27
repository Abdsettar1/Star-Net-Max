import { logger } from "../core"
/**
 * Distributed Signaling Layer for WebRTC
 * No centralized signaling server - uses DHT for peer discovery and WebRTC negotiation
 */

import { cryptoEngine } from "../core"
import { distributedDAG } from "../storage/distributed-dag"

export interface SignalingMessage {
  id: string
  type: "offer" | "answer" | "ice-candidate" | "peer-announce" | "peer-query"
  fromPeerId: string
  toPeerId: string
  payload: RTCSessionDescriptionInit | RTCIceCandidateInit | PeerAnnouncement | null
  timestamp: number
  ttl: number
  signature: string
}

export interface PeerAnnouncement {
  peerId: string
  publicKey: JsonWebKey
  capabilities: string[]
  endpoint?: string
  multiaddr?: string[]
  timestamp: number
}

export interface SignalingChannel {
  peerId: string
  ready: boolean
  announcementId: string | null
}

const ANNOUNCEMENT_TTL = 3600000 // 1 hour
const ICE_CANDIDATE_TTL = 30000 // 30 seconds
const SIGNALING_NAMESPACE = "starnet:signaling"

class DistributedSignaling {
  private peerId = ""
  private publicKey: JsonWebKey | null = null
  private signingKey: CryptoKey | null = null
  private messageHandlers: Map<string, ((msg: SignalingMessage) => void)[]> = new Map()
  private announcementId: string | null = null
  private reannounceInterval: NodeJS.Timeout | null = null

  /**
   * Initialize distributed signaling with peer identity
   */
  async initialize(peerId: string, keyPair?: CryptoKeyPair): Promise<SignalingChannel> {
    this.peerId = peerId

    // Export public key for announcements
    if (keyPair) {
      this.publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey)
      this.signingKey = keyPair.privateKey
    }

    // Start listening for signaling messages from DAG
    this.startListening()

    // Announce our presence to the network
    await this.announcePeer()

    // Re-announce periodically
    this.reannounceInterval = setInterval(() => {
      this.announcePeer()
    }, ANNOUNCEMENT_TTL / 2)

    logger.log("INFO", "Signaling", "Initialized with peer ID:", peerId.substring(0, 16))

    return {
      peerId: this.peerId,
      ready: true,
      announcementId: this.announcementId,
    }
  }

  /**
   * Announce this peer to the network via DHT
   */
  private async announcePeer(): Promise<void> {
    if (!this.publicKey) {
      logger.log("WARN", "Signaling", "Cannot announce without public key")
      return
    }

    const announcement: PeerAnnouncement = {
      peerId: this.peerId,
      publicKey: this.publicKey,
      capabilities: ["webrtc", "messaging", "storage"],
      timestamp: Date.now(),
    }

    const message: SignalingMessage = {
      id: await cryptoEngine.hash(JSON.stringify(announcement)),
      type: "peer-announce",
      fromPeerId: this.peerId,
      toPeerId: "*", // Broadcast
      payload: announcement,
      timestamp: Date.now(),
      ttl: ANNOUNCEMENT_TTL,
      signature: "",
    }

    // Sign the message
    if (this.signingKey) {
      message.signature = await this.signMessage(message)
    }

    // Store in DHT under peer discovery namespace
    const key = `${SIGNALING_NAMESPACE}:peer:${this.peerId}`
    await distributedDAG.put(key, message, { ttl: ANNOUNCEMENT_TTL })

    this.announcementId = message.id
    logger.log("INFO", "Signaling", "Announced peer to network")
  }

  /**
   * Query network for a specific peer
   */
  async findPeer(targetPeerId: string): Promise<PeerAnnouncement | null> {
    const key = `${SIGNALING_NAMESPACE}:peer:${targetPeerId}`

    try {
      const message = (await distributedDAG.get(key)) as SignalingMessage

      if (message && message.type === "peer-announce" && message.payload) {
        // Verify signature
        if (await this.verifyMessage(message)) {
          return message.payload as PeerAnnouncement
        }
      }
    } catch (error) {
      logger.log("WARN", "Signaling", "Peer not found:", targetPeerId.substring(0, 16))
    }

    return null
  }

  /**
   * Send WebRTC offer to peer via DHT
   */
  async sendOffer(targetPeerId: string, offer: RTCSessionDescriptionInit): Promise<string> {
    const message: SignalingMessage = {
      id: await cryptoEngine.hash(JSON.stringify(offer) + Date.now()),
      type: "offer",
      fromPeerId: this.peerId,
      toPeerId: targetPeerId,
      payload: offer,
      timestamp: Date.now(),
      ttl: 60000, // 1 minute
      signature: "",
    }

    if (this.signingKey) {
      message.signature = await this.signMessage(message)
    }

    // Store offer in DHT under recipient's mailbox
    const mailboxKey = `${SIGNALING_NAMESPACE}:mailbox:${targetPeerId}:${message.id}`
    await distributedDAG.put(mailboxKey, message, { ttl: 60000 })

    logger.log("INFO", "Signaling", "Sent offer to:", targetPeerId.substring(0, 16))
    return message.id
  }

  /**
   * Send WebRTC answer to peer via DHT
   */
  async sendAnswer(targetPeerId: string, answer: RTCSessionDescriptionInit): Promise<string> {
    const message: SignalingMessage = {
      id: await cryptoEngine.hash(JSON.stringify(answer) + Date.now()),
      type: "answer",
      fromPeerId: this.peerId,
      toPeerId: targetPeerId,
      payload: answer,
      timestamp: Date.now(),
      ttl: 60000,
      signature: "",
    }

    if (this.signingKey) {
      message.signature = await this.signMessage(message)
    }

    const mailboxKey = `${SIGNALING_NAMESPACE}:mailbox:${targetPeerId}:${message.id}`
    await distributedDAG.put(mailboxKey, message, { ttl: 60000 })

    logger.log("INFO", "Signaling", "Sent answer to:", targetPeerId.substring(0, 16))
    return message.id
  }

  /**
   * Send ICE candidate to peer via DHT
   */
  async sendIceCandidate(targetPeerId: string, candidate: RTCIceCandidateInit): Promise<string> {
    const message: SignalingMessage = {
      id: await cryptoEngine.hash(JSON.stringify(candidate) + Date.now()),
      type: "ice-candidate",
      fromPeerId: this.peerId,
      toPeerId: targetPeerId,
      payload: candidate,
      timestamp: Date.now(),
      ttl: ICE_CANDIDATE_TTL,
      signature: "",
    }

    if (this.signingKey) {
      message.signature = await this.signMessage(message)
    }

    const mailboxKey = `${SIGNALING_NAMESPACE}:mailbox:${targetPeerId}:${message.id}`
    await distributedDAG.put(mailboxKey, message, { ttl: ICE_CANDIDATE_TTL })

    return message.id
  }

  /**
   * Start listening for incoming signaling messages
   */
  private startListening(): void {
    // Poll mailbox periodically
    setInterval(async () => {
      await this.checkMailbox()
    }, 2000) // Check every 2 seconds
  }

  /**
   * Check mailbox for new signaling messages
   */
  private async checkMailbox(): Promise<void> {
    const mailboxPrefix = `${SIGNALING_NAMESPACE}:mailbox:${this.peerId}`

    try {
      // Query all messages in our mailbox
      const messages = await distributedDAG.query(mailboxPrefix)

      for (const msg of messages) {
        const signalingMsg = msg as unknown as SignalingMessage

        // Verify message
        if (!(await this.verifyMessage(signalingMsg))) {
          logger.log("WARN", "Signaling", "Invalid message signature, ignoring")
          continue
        }

        // Emit to handlers
        const handlers = this.messageHandlers.get(signalingMsg.type) || []
        handlers.forEach((handler) => handler(signalingMsg))

        // Delete processed message
        const key = `${mailboxPrefix}:${signalingMsg.id}`
        await distributedDAG.delete(key)
      }
    } catch (error) {
      // Mailbox empty or error, ignore
    }
  }

  /**
   * Subscribe to signaling messages
   */
  onMessage(type: SignalingMessage["type"], handler: (message: SignalingMessage) => void): () => void {
    const handlers = this.messageHandlers.get(type) || []
    handlers.push(handler)
    this.messageHandlers.set(type, handlers)

    return () => {
      const idx = handlers.indexOf(handler)
      if (idx > -1) handlers.splice(idx, 1)
    }
  }

  /**
   * Sign a signaling message
   */
  private async signMessage(message: SignalingMessage): Promise<string> {
    if (!this.signingKey) return ""

    const messageData = JSON.stringify({ ...message, signature: "" })
    const signatureBuffer = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      this.signingKey,
      new TextEncoder().encode(messageData),
    )

    return Array.from(new Uint8Array(signatureBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  }

  /**
   * Verify message signature
   */
  private async verifyMessage(message: SignalingMessage): Promise<boolean> {
    if (!message.signature) return false

    try {
      // Get sender's public key
      const peerAnnouncement = await this.findPeer(message.fromPeerId)
      if (!peerAnnouncement || !peerAnnouncement.publicKey) return false

      const publicKey = await crypto.subtle.importKey(
        "jwk",
        peerAnnouncement.publicKey,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      )

      const messageData = JSON.stringify({ ...message, signature: "" })
      const signatureBytes = Uint8Array.from(
        message.signature.match(/.{2}/g)?.map((byte) => Number.parseInt(byte, 16)) || [],
      )

      return await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        signatureBytes,
        new TextEncoder().encode(messageData),
      )
    } catch (error) {
      logger.log("ERROR", "Signaling", "Signature verification failed:", undefined, error)
      return false
    }
  }

  /**
   * Shutdown signaling
   */
  shutdown(): void {
    if (this.reannounceInterval) {
      clearInterval(this.reannounceInterval)
    }

    // Remove our announcement
    if (this.announcementId) {
      const key = `${SIGNALING_NAMESPACE}:peer:${this.peerId}`
      distributedDAG.delete(key)
    }

    this.messageHandlers.clear()
    logger.log("INFO", "Signaling", "Shutdown complete")
  }

  /**
   * List all announced peers in the network
   */
  async discoverPeers(): Promise<PeerAnnouncement[]> {
    const prefix = `${SIGNALING_NAMESPACE}:peer:`
    const messages = await distributedDAG.query(prefix)

    const peers: PeerAnnouncement[] = []
    for (const msg of messages) {
      const signalingMsg = msg as unknown as SignalingMessage
      if (signalingMsg.type === "peer-announce" && signalingMsg.payload && (await this.verifyMessage(signalingMsg))) {
        peers.push(signalingMsg.payload as PeerAnnouncement)
      }
    }

    return peers
  }
}

export const distributedSignaling = new DistributedSignaling()
