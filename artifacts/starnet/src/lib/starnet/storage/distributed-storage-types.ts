/**
 * Type contracts and tunable constants for the distributed storage engine.
 *
 * Pure data — no runtime imports. Splitting these out keeps the engine
 * file focused on behaviour and lets tests assert against the message
 * shapes without spinning up the engine.
 */

// ═══════════════════════════════════════════════════════════════
// CORE TYPES
// ═══════════════════════════════════════════════════════════════

export interface StoredItem {
  key: string
  value: unknown
  hash: string
  timestamp: number
  /** Time-to-live in ms; `0` means permanent. */
  ttl: number
  /** Peer ids that are known to hold a replica. */
  replicas: string[]
  version: number
  signature: string
}

export interface ReplicationRequest {
  key: string
  item: StoredItem
  requesterId: string
}

export interface ReplicationStatus {
  key: string
  replicaCount: number
  targetReplicas: number
  lastReplicated: number
}

export interface StorageStats {
  totalItems: number
  totalSize: number
  averageReplicas: number
  underReplicated: number
}

export interface SetItemOptions {
  /** Time-to-live in ms (`0` or omitted ⇒ permanent). */
  ttl?: number
  /** When `false`, skip P2P replication. Defaults to `true`. */
  replicate?: boolean
}

// ═══════════════════════════════════════════════════════════════
// WIRE MESSAGES — discriminated union exchanged over SGN
// ═══════════════════════════════════════════════════════════════

export interface ReplicateMessage {
  type: "storage-replicate"
  item: StoredItem
}

export interface FetchMessage {
  type: "storage-fetch"
  key: string
  /**
   * Correlation id echoed back by the responder so the requester
   * can match the response to a specific awaiting promise.
   * See `core/request-correlation.ts`.
   */
  requestId: string
}

export interface FetchResponseMessage {
  type: "storage-fetch-response"
  item: StoredItem
  /** Correlation id copied from the originating {@link FetchMessage}. */
  requestId: string
}

export interface DeleteMessage {
  type: "storage-delete"
  key: string
  timestamp: number
}

/** Any payload the storage engine recognises on the SGN `data` channel. */
export type StorageMessage =
  | ReplicateMessage
  | FetchMessage
  | FetchResponseMessage
  | DeleteMessage

/** Type guard — returns `true` iff the payload is a recognised storage message. */
export function isStorageMessage(payload: unknown): payload is StorageMessage {
  if (typeof payload !== "object" || payload === null) return false
  const t = (payload as { type?: unknown }).type
  return (
    t === "storage-replicate" ||
    t === "storage-fetch" ||
    t === "storage-fetch-response" ||
    t === "storage-delete"
  )
}

// ═══════════════════════════════════════════════════════════════
// TUNABLES
// ═══════════════════════════════════════════════════════════════

/** Each item is replicated to at most this many peers. */
export const TARGET_REPLICAS = 3

/** How often to top up under-replicated items. */
export const REPLICATION_INTERVAL_MS = 60_000 // 1 min

/** How often to sweep items past their TTL. */
export const TTL_CHECK_INTERVAL_MS = 30_000 // 30 s

/**
 * How long {@link DistributedStorageEngine.getItem} waits for a
 * `storage-fetch-response` after fanning out a `storage-fetch`
 * to every known storage peer. Exceeding this resolves the
 * outer `getItem` to `null` rather than throwing.
 */
export const FETCH_TIMEOUT_MS = 5_000

/** IndexedDB database name + schema version. */
export const IDB_DB_NAME = "starnet_storage"
export const IDB_DB_VERSION = 1
export const IDB_STORE_NAME = "items"
