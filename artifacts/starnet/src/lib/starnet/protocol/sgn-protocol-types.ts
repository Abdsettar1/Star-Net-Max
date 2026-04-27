/**
 * Type contracts and tunable constants for the SGN (StarGate Network)
 * peer-to-peer protocol. Pure data — no runtime imports — so the
 * heavier engine module can stay focused on logic.
 */

// ============================================
// TYPES
// ============================================

export interface PeerId {
  id: string
  publicKey: string
  fingerprint: string
}

export interface PeerConnection {
  peerId: string
  rtcConnection: RTCPeerConnection
  dataChannel: RTCDataChannel | null
  encryptionKey: CryptoKey | null
  status: "connecting" | "connected" | "disconnected" | "error"
  createdAt: number
  lastActivity: number
  latency: number
}

export interface SGNMessage {
  id: string
  type: "handshake" | "data" | "search" | "broadcast" | "ack" | "ping" | "pong"
  payload: unknown
  senderId: string
  recipientId?: string
  timestamp: number
  nonce: string
  signature: string
  encrypted: boolean
}

export interface NetworkStats {
  connectedPeers: number
  totalDiscoveredPeers: number
  messagesSent: number
  messagesReceived: number
  bytesTransferred: number
  averageLatency: number
  uptime: number
  networkHealth: "excellent" | "good" | "fair" | "poor"
}

// ============================================
// CONSTANTS
// ============================================

/** Public Google STUN servers used for NAT traversal. */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun3.l.google.com:19302" },
  { urls: "stun:stun4.l.google.com:19302" },
]

/** Hard cap on simultaneous WebRTC peer connections. */
export const MAX_CONNECTIONS = 50

/** How often (ms) to ping each peer and refresh stats. */
export const HEARTBEAT_INTERVAL_MS = 30_000

/** A connection is considered stale (and torn down) after this many ms with no activity. */
export const CONNECTION_TIMEOUT_MS = 10_000

/** ICE candidate pool size pre-warmed on each `RTCPeerConnection`. */
export const ICE_CANDIDATE_POOL_SIZE = 10

/** Data-channel `maxRetransmits` setting. */
export const DATA_CHANNEL_MAX_RETRANSMITS = 3

/** Bytes of random nonce attached to every signed message. */
export const NONCE_BYTES = 12

// ============================================
// FACTORIES
// ============================================

/** Returns a fresh zeroed `NetworkStats` record. */
export function createDefaultNetworkStats(): NetworkStats {
  return {
    connectedPeers: 0,
    totalDiscoveredPeers: 0,
    messagesSent: 0,
    messagesReceived: 0,
    bytesTransferred: 0,
    averageLatency: 0,
    uptime: 0,
    networkHealth: "good",
  }
}
