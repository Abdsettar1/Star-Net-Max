/**
 * Type contracts and tunable constants for the message-replication
 * engine. Pure data — no runtime imports.
 */

// ═══════════════════════════════════════════════════════════════
// CORE TYPES
// ═══════════════════════════════════════════════════════════════

export interface ReplicatedMessage {
  id: string
  content: unknown
  senderId: string
  receiverId: string
  timestamp: number
  /** Time-to-live in ms, baked into `expiresAt`. */
  ttl: number
  expiresAt: number
  replicaCount: number
  /** Peer ids known to hold a replica. */
  replicas: string[]
  hash: string
  signature: string
}

export interface ReplicationRequest {
  messageId: string
  message: ReplicatedMessage
  requesterId: string
  priority: "low" | "normal" | "high"
}

export interface ReplicationAck {
  messageId: string
  peerId: string
  timestamp: number
  success: boolean
}

export interface MessageGossip {
  messageIds: string[]
  fromPeer: string
  timestamp: number
}

export interface ReplicationStatus {
  messageId: string
  replicaCount: number
  targetReplicas: number
  isFullyReplicated: boolean
  expiresIn: number
}

export interface ReplicationStats {
  totalMessages: number
  replicatedMessages: number
  pendingReplications: number
  averageReplicaCount: number
}

// ═══════════════════════════════════════════════════════════════
// WIRE MESSAGES — discriminated union exchanged over SGN
// ═══════════════════════════════════════════════════════════════

export interface ReplicateWireMsg {
  type: "message-replicate"
  request: ReplicationRequest
}

export interface ReplicationAckWireMsg {
  type: "replication-ack"
  ack: ReplicationAck
}

export interface FetchWireMsg {
  type: "message-fetch"
  messageId: string
  /**
   * Correlation id echoed back by the responder so the requester
   * can match the response to a specific awaiting promise.
   * See `core/request-correlation.ts`.
   */
  requestId: string
}

export interface FetchResponseWireMsg {
  type: "message-fetch-response"
  message: ReplicatedMessage
  /** Correlation id copied from the originating {@link FetchWireMsg}. */
  requestId: string
}

export interface DeleteWireMsg {
  type: "message-delete"
  messageId: string
  timestamp: number
}

export interface GossipWireMsg extends MessageGossip {
  type: "message-gossip"
}

/** Any payload the replication engine recognises on the SGN `data` channel. */
export type ReplicationWireMsg =
  | ReplicateWireMsg
  | ReplicationAckWireMsg
  | FetchWireMsg
  | FetchResponseWireMsg
  | DeleteWireMsg
  | GossipWireMsg

/** Type guard — returns `true` iff the payload is a recognised replication message. */
export function isReplicationWireMsg(payload: unknown): payload is ReplicationWireMsg {
  if (typeof payload !== "object" || payload === null) return false
  const t = (payload as { type?: unknown }).type
  return (
    t === "message-replicate" ||
    t === "replication-ack" ||
    t === "message-fetch" ||
    t === "message-fetch-response" ||
    t === "message-delete" ||
    t === "message-gossip"
  )
}

// ═══════════════════════════════════════════════════════════════
// TUNABLES
// ═══════════════════════════════════════════════════════════════

/** Each message replicates to at most this many peers. */
export const TARGET_REPLICAS = 3

/** A message below this replica count counts as "pending". */
export const MIN_REPLICAS = 2

/** A pending replication is retried after this many ms with no progress. */
export const REPLICATION_TIMEOUT_MS = 5_000

/** How often the gossip round runs. */
export const GOSSIP_INTERVAL_MS = 30_000

/** How often expired messages are swept and pending replications retried. */
export const TTL_CHECK_INTERVAL_MS = 10_000

/** Default message lifetime — 30 days. */
export const MAX_MESSAGE_AGE_MS = 30 * 24 * 60 * 60 * 1_000

/** Per-round gossip envelope size cap. */
export const MAX_GOSSIP_MESSAGES = 50

/** Number of random peers to gossip to each round. */
export const GOSSIP_FANOUT = 3

/**
 * How long {@link MessageReplicationEngine.getMessage} waits for a
 * `message-fetch-response` after fanning out a `message-fetch` to
 * every known storage peer. Exceeding this resolves the outer
 * `getMessage` to `undefined` rather than throwing.
 */
export const FETCH_TIMEOUT_MS = 5_000
