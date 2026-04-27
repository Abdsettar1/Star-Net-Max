/**
 * ═══════════════════════════════════════════════════════════════
 * Distributed Storage Engine
 * ═══════════════════════════════════════════════════════════════
 *
 * `localStorage`-style API backed by IndexedDB locally and replicated
 * across the SGN peer mesh. Three layers cooperate:
 *
 *   - In-memory cache  — fast hot path for `getItem`
 *   - IndexedDB        — durable per-browser persistence (see {@link IndexedDBAdapter})
 *   - SGN replication  — peer-to-peer copies for survivability
 *
 * Implementation is split for readability:
 *   - `distributed-storage-types.ts` — types, message contracts, tunables
 *   - `distributed-storage-idb.ts`   — IndexedDB wrapper
 *   - `distributed-storage.ts`       — this file — engine + singleton + shim
 */

import {
  RequestCorrelator,
  RequestTimeoutError,
  cryptoEngine,
  logger,
} from "../core"
import { peerDiscovery } from "../protocol/peer-discovery"
import { sgnProtocolEngine } from "../protocol/sgn-protocol"

import { IndexedDBAdapter } from "./distributed-storage-idb"
import {
  FETCH_TIMEOUT_MS,
  REPLICATION_INTERVAL_MS,
  TARGET_REPLICAS,
  TTL_CHECK_INTERVAL_MS,
  isStorageMessage,
  type ReplicationStatus,
  type SetItemOptions,
  type StorageStats,
  type StoredItem,
} from "./distributed-storage-types"

// Re-export the type surface so existing imports
// `from "@/lib/starnet/storage/distributed-storage"` keep working.
export type {
  ReplicationRequest,
  ReplicationStatus,
  SetItemOptions,
  StorageStats,
  StoredItem,
} from "./distributed-storage-types"

// ═══════════════════════════════════════════════════════════════
// ENGINE
// ═══════════════════════════════════════════════════════════════

class DistributedStorageEngine {
  private idb = new IndexedDBAdapter()
  private initialized = false
  private replicationInterval: ReturnType<typeof setInterval> | null = null
  private ttlCheckInterval: ReturnType<typeof setInterval> | null = null
  private memoryCache = new Map<string, StoredItem>()

  /**
   * Tracks in-flight `storage-fetch` requests so the matching
   * `storage-fetch-response` can resolve the awaiting `getItem`
   * call. Each entry is keyed by a fresh `requestId` and carries
   * the originally-requested `key` so we can validate the response
   * isn't lying about which item it answers.
   */
  private fetchCorrelator = new RequestCorrelator<StoredItem>()
  private fetchKeyByRequestId = new Map<string, string>()

  // ============================================
  // LIFECYCLE
  // ============================================

  async initialize(): Promise<void> {
    if (this.initialized) return

    logger.log("INFO", "DistributedStorage", "Initializing...")

    await this.idb.open()

    // Hydrate the in-memory cache from disk.
    const items = await this.idb.getAll()
    for (const item of items) {
      this.memoryCache.set(item.key, item)
    }

    this.setupReplicationHandlers()
    this.startReplication()
    this.startTTLCheck()

    this.initialized = true
    logger.log("INFO", "DistributedStorage", "Initialized with", [items.length, "items"])
  }

  shutdown(): void {
    if (this.replicationInterval) clearInterval(this.replicationInterval)
    if (this.ttlCheckInterval) clearInterval(this.ttlCheckInterval)
    this.replicationInterval = null
    this.ttlCheckInterval = null
    // Unblock any awaiting `getItem` callers instead of leaving them
    // dangling on the timeout when the engine is torn down.
    this.fetchCorrelator.rejectAll("DistributedStorageEngine shutdown")
    this.fetchKeyByRequestId.clear()
    this.initialized = false
    logger.log("INFO", "DistributedStorage", "Shutdown complete")
  }

  // ============================================
  // PUBLIC CRUD
  // ============================================

  /** Persist `value` under `key`, replicating to peers by default. */
  async setItem(key: string, value: unknown, options: SetItemOptions = {}): Promise<void> {
    const serialized = JSON.stringify(value)
    const hash = await cryptoEngine.hash(serialized)

    const item: StoredItem = {
      key,
      value,
      hash,
      timestamp: Date.now(),
      ttl: options.ttl || 0,
      replicas: [],
      version: 1,
      signature: "",
    }

    // Bump version + carry over existing replica list.
    const existing = this.memoryCache.get(key)
    if (existing) {
      item.version = existing.version + 1
      item.replicas = existing.replicas
    }

    this.memoryCache.set(key, item)
    await this.idb.put(item)

    if (options.replicate !== false) {
      await this.replicateItem(item)
    }

    logger.log("INFO", "DistributedStorage", "Set item:", [key, "version:", item.version])
  }

  /**
   * Read `key`. Returns the stored value, or `null` if absent / expired.
   * Cache fall-through order: memory → IndexedDB → peers.
   */
  async getItem(key: string): Promise<unknown> {
    let item = this.memoryCache.get(key)

    if (!item) {
      item = await this.idb.get(key)
      if (item) this.memoryCache.set(key, item)
    }

    // Honour TTL on the read path.
    if (item && item.ttl > 0 && Date.now() - item.timestamp > item.ttl) {
      await this.removeItem(key)
      return undefined
    }

    if (!item) {
      item = await this.fetchFromPeers(key)
      if (item) {
        this.memoryCache.set(key, item)
        await this.idb.put(item)
      }
    }

    return item?.value || null
  }

  async removeItem(key: string): Promise<void> {
    this.memoryCache.delete(key)
    await this.idb.delete(key)
    await this.broadcastDeletion(key)
    logger.log("INFO", "DistributedStorage", "Removed item:", key)
  }

  async clear(): Promise<void> {
    this.memoryCache.clear()
    await this.idb.clear()
    logger.log("INFO", "DistributedStorage", "Cleared all storage")
  }

  async keys(): Promise<string[]> {
    const items = await this.idb.getAll()
    return items.map((item) => item.key)
  }

  // ============================================
  // REPLICATION (private)
  // ============================================

  private async replicateItem(item: StoredItem): Promise<void> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage")
    const targetPeers = storagePeers.slice(0, TARGET_REPLICAS)

    for (const peer of targetPeers) {
      try {
        await sgnProtocolEngine.sendMessage(
          peer.id,
          "data",
          { type: "storage-replicate", item },
          { encrypt: true },
        )
        if (!item.replicas.includes(peer.id)) {
          item.replicas.push(peer.id)
        }
      } catch {
        logger.log(
          "WARN",
          "DistributedStorage",
          "Failed to replicate to peer:",
          peer.id.substring(0, 16),
        )
      }
    }

    if (item.replicas.length > 0) {
      this.memoryCache.set(item.key, item)
      await this.idb.put(item)
    }
  }

  /**
   * Fan a `storage-fetch` out to every known storage peer in
   * parallel under one shared `requestId`, then await the first
   * matching `storage-fetch-response` via {@link fetchCorrelator}.
   *
   * Resolution rules:
   *   - First valid response (key matches the originally-requested
   *     key) wins; later duplicates from other peers are silently
   *     dropped by the correlator.
   *   - Returns `undefined` if no peer answers within
   *     {@link FETCH_TIMEOUT_MS} or the response key mismatches.
   */
  private async fetchFromPeers(key: string): Promise<StoredItem | undefined> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage")
    if (storagePeers.length === 0) return undefined

    const requestId = this.fetchCorrelator.generateId()
    this.fetchKeyByRequestId.set(requestId, key)
    const awaitResponse = this.fetchCorrelator.await(requestId, FETCH_TIMEOUT_MS)

    await Promise.allSettled(
      storagePeers.map(async (peer) => {
        try {
          await sgnProtocolEngine.sendMessage(
            peer.id,
            "data",
            { type: "storage-fetch", key, requestId },
            { encrypt: true },
          )
        } catch {
          logger.log(
            "WARN",
            "DistributedStorage",
            "Failed to fetch from peer:",
            peer.id.substring(0, 16),
          )
        }
      }),
    )

    try {
      const item = await awaitResponse
      // Validate the responder echoed the key we actually asked for.
      if (item.key !== key) {
        logger.log(
          "WARN",
          "DistributedStorage",
          "Peer returned mismatched key:",
          [item.key, "expected:", key],
        )
        return undefined
      }
      return item
    } catch (err) {
      if (err instanceof RequestTimeoutError) {
        logger.log(
          "INFO",
          "DistributedStorage",
          "Fetch timed out for key:",
          key,
        )
      }
      return undefined
    } finally {
      this.fetchKeyByRequestId.delete(requestId)
    }
  }

  private async broadcastDeletion(key: string): Promise<void> {
    await sgnProtocolEngine.broadcast("data", {
      type: "storage-delete",
      key,
      timestamp: Date.now(),
    })
  }

  /**
   * Wire the SGN `data` channel to handle the four storage message
   * variants. All payloads are validated through {@link isStorageMessage}
   * — anything else is silently ignored, never coerced.
   */
  private setupReplicationHandlers(): void {
    sgnProtocolEngine.onMessage("data", async (message) => {
      const payload = message.payload
      if (!isStorageMessage(payload)) return

      switch (payload.type) {
        case "storage-replicate": {
          this.memoryCache.set(payload.item.key, payload.item)
          await this.idb.put(payload.item)
          logger.log("INFO", "DistributedStorage", "Received replica:", payload.item.key)
          return
        }
        case "storage-fetch": {
          const item = this.memoryCache.get(payload.key)
          if (item) {
            // Echo the originator's requestId verbatim so the
            // requesting side's correlator can match the response.
            await sgnProtocolEngine.sendMessage(
              message.senderId,
              "data",
              {
                type: "storage-fetch-response",
                item,
                requestId: payload.requestId,
              },
              { encrypt: true },
            )
          }
          return
        }
        case "storage-fetch-response": {
          // Always cache locally — even unsolicited responses are
          // a valid hint that the peer holds this key.
          this.memoryCache.set(payload.item.key, payload.item)
          await this.idb.put(payload.item)

          // Resolve the awaiting `getItem` if the requestId matches a
          // pending correlator entry. Returns false (silently) for
          // late duplicates after another peer already won.
          this.fetchCorrelator.resolve(payload.requestId, payload.item)

          logger.log(
            "INFO",
            "DistributedStorage",
            "Received item from peer:",
            payload.item.key,
          )
          return
        }
        case "storage-delete": {
          await this.removeItem(payload.key)
          return
        }
      }
    })
  }

  // ============================================
  // BACKGROUND TASKS (private)
  // ============================================

  private startReplication(): void {
    this.replicationInterval = setInterval(async () => {
      const items = Array.from(this.memoryCache.values())
      for (const item of items) {
        if (item.replicas.length < TARGET_REPLICAS) {
          await this.replicateItem(item)
        }
      }
    }, REPLICATION_INTERVAL_MS)
  }

  private startTTLCheck(): void {
    this.ttlCheckInterval = setInterval(async () => {
      const now = Date.now()
      const items = Array.from(this.memoryCache.values())
      for (const item of items) {
        if (item.ttl > 0 && now - item.timestamp > item.ttl) {
          await this.removeItem(item.key)
        }
      }
    }, TTL_CHECK_INTERVAL_MS)
  }

  // ============================================
  // INSPECTORS
  // ============================================

  getReplicationStatus(): ReplicationStatus[] {
    return Array.from(this.memoryCache.values()).map((item) => ({
      key: item.key,
      replicaCount: item.replicas.length,
      targetReplicas: TARGET_REPLICAS,
      lastReplicated: item.timestamp,
    }))
  }

  getStats(): StorageStats {
    const items = Array.from(this.memoryCache.values())

    const totalSize = items.reduce(
      (sum, item) => sum + new Blob([JSON.stringify(item.value)]).size,
      0,
    )
    const averageReplicas =
      items.length > 0
        ? items.reduce((sum, item) => sum + item.replicas.length, 0) / items.length
        : 0
    const underReplicated = items.filter(
      (item) => item.replicas.length < TARGET_REPLICAS,
    ).length

    return {
      totalItems: items.length,
      totalSize,
      averageReplicas: Math.round(averageReplicas * 10) / 10,
      underReplicated,
    }
  }
}

/** Process-wide singleton. */
export const distributedStorage = new DistributedStorageEngine()

// ═══════════════════════════════════════════════════════════════
// COMPATIBILITY LAYER — drop-in replacement for `localStorage`
// ═══════════════════════════════════════════════════════════════

export const storage = {
  async setItem(key: string, value: string, ttl?: number): Promise<void> {
    await distributedStorage.setItem(key, value, { ttl })
  },

  async getItem(key: string): Promise<string | null> {
    const value = await distributedStorage.getItem(key)
    return value ? String(value) : null
  },

  async removeItem(key: string): Promise<void> {
    await distributedStorage.removeItem(key)
  },

  async clear(): Promise<void> {
    await distributedStorage.clear()
  },

  async key(index: number): Promise<string | null> {
    const keys = await distributedStorage.keys()
    return keys[index] || null
  },

  async length(): Promise<number> {
    const keys = await distributedStorage.keys()
    return keys.length
  },
}
