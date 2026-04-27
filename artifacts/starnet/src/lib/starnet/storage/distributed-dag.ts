import { logger } from "../core"
/**
 * Distributed DAG Storage
 * Content-addressable storage using Directed Acyclic Graph
 */

import { cryptoEngine } from "../core"
import { sgnProtocolEngine } from "../protocol/sgn-protocol"
import { peerDiscovery } from "../protocol/peer-discovery"

// ═══════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════

export interface DAGNode {
  hash: string
  data: unknown
  links: string[] // Hashes of linked nodes
  timestamp: number
  signature: string
  metadata: DAGNodeMetadata
}

export interface DAGNodeMetadata {
  type: string
  size: number
  contentType?: string
  tags: string[]
}

export interface StorageStats {
  totalNodes: number
  totalSize: number
  oldestNode: number
  newestNode: number
}

export interface QueryOptions {
  limit?: number
  offset?: number
  sortBy?: "timestamp" | "size"
  sortOrder?: "asc" | "desc"
  tags?: string[]
}

// ═══════════════════════════════════════════════════════════════
// DISTRIBUTED DAG
// ═══════════════════════════════════════════════════════════════

class DistributedDAG {
  private nodes = new Map<string, DAGNode>()
  private initialized = false
  private replicationInterval: NodeJS.Timeout | null = null

  /**
   * Initialize the DAG storage
   */
  async initialize(): Promise<void> {
    if (this.initialized) return

    logger.log("INFO", "DistributedDAG", "Initializing...")
    await this.loadFromDistributedStorage()

    this.startReplication()

    this.initialized = true
  }

  /**
   * Store data in DAG and return hash
   */
  async put(key: string, data: unknown, options: { ttl?: number } = {}): Promise<string> {
    const serialized = JSON.stringify(data)
    const hash = await cryptoEngine.hash(serialized + key)

    const node: DAGNode = {
      hash,
      data,
      links: [],
      timestamp: Date.now(),
      signature: "",
      metadata: {
        type: "data",
        size: new Blob([serialized]).size,
        tags: [key],
      },
    }

    this.nodes.set(key, node)
    await this.saveToDistributedStorage()

    await this.replicateNode(node)

    return hash
  }

  /**
   * Get data from DAG by hash
   */
  async get(key: string): Promise<unknown | undefined> {
    let node = this.nodes.get(key)

    if (!node) {
      node = await this.fetchFromPeers(key)
      if (node) {
        this.nodes.set(key, node)
        await this.saveToDistributedStorage()
      }
    }

    return node?.data
  }

  /**
   * Query nodes by criteria
   */
  async query(prefix: string): Promise<unknown[]> {
    const results: unknown[] = []

    for (const [key, node] of this.nodes) {
      if (key.startsWith(prefix)) {
        results.push(node.data)
      }
    }

    return results
  }

  /**
   * Delete node from DAG
   */
  async delete(key: string): Promise<boolean> {
    const deleted = this.nodes.delete(key)
    if (deleted) {
      await this.saveToDistributedStorage()
      await this.broadcastDeletion(key)
    }
    return deleted
  }

  /**
   * Get storage statistics
   */
  getStats(): StorageStats {
    const nodes = Array.from(this.nodes.values())

    return {
      totalNodes: nodes.length,
      totalSize: nodes.reduce((sum, node) => sum + node.metadata.size, 0),
      oldestNode: nodes.length > 0 ? Math.min(...nodes.map((n) => n.timestamp)) : 0,
      newestNode: nodes.length > 0 ? Math.max(...nodes.map((n) => n.timestamp)) : 0,
    }
  }

  private async loadFromDistributedStorage(): Promise<void> {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") return

    try {
      const db = await this.openIndexedDB()
      const transaction = db.transaction(["dag_nodes"], "readonly")
      const store = transaction.objectStore("dag_nodes")
      const request = store.getAll()

      await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const nodes = request.result as Array<{ key: string; node: DAGNode }>
          nodes.forEach(({ key, node }) => {
            this.nodes.set(key, node)
          })
          resolve()
        }
        request.onerror = () => reject(request.error)
      })

      db.close()
      logger.log("INFO", "DistributedDAG", "Loaded", [this.nodes.size, "nodes from IndexedDB"])
    } catch (error) {
      logger.log("ERROR", "DistributedDAG", "Failed to load:", undefined, error)
    }
  }

  private async saveToDistributedStorage(): Promise<void> {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") return

    try {
      const db = await this.openIndexedDB()
      const transaction = db.transaction(["dag_nodes"], "readwrite")
      const store = transaction.objectStore("dag_nodes")

      // Clear and repopulate
      await new Promise<void>((resolve, reject) => {
        const clearRequest = store.clear()
        clearRequest.onsuccess = () => resolve()
        clearRequest.onerror = () => reject(clearRequest.error)
      })

      for (const [key, node] of this.nodes) {
        await new Promise<void>((resolve, reject) => {
          const putRequest = store.put({ key, node })
          putRequest.onsuccess = () => resolve()
          putRequest.onerror = () => reject(putRequest.error)
        })
      }

      db.close()
    } catch (error) {
      logger.log("ERROR", "DistributedDAG", "Failed to save:", undefined, error)
    }
  }

  private async openIndexedDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("starnet_dag", 1)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains("dag_nodes")) {
          db.createObjectStore("dag_nodes", { keyPath: "key" })
        }
      }
    })
  }

  private async replicateNode(node: DAGNode): Promise<void> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage").slice(0, 3)

    for (const peer of storagePeers) {
      try {
        await sgnProtocolEngine.sendMessage(
          peer.id,
          "data",
          {
            type: "dag-replicate",
            node,
          },
          { encrypt: true },
        )
      } catch (error) {
        logger.log("WARN", "DistributedDAG", "Failed to replicate to peer:", peer.id.substring(0, 16))
      }
    }
  }

  private async fetchFromPeers(key: string): Promise<DAGNode | undefined> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage")

    for (const peer of storagePeers) {
      try {
        await sgnProtocolEngine.sendMessage(
          peer.id,
          "search",
          {
            type: "dag-fetch",
            key,
          },
          { encrypt: true },
        )

        // In real implementation, wait for response
        logger.log("INFO", "DistributedDAG", "Requested node from peer:", peer.id.substring(0, 16))
      } catch (error) {
        logger.log("WARN", "DistributedDAG", "Failed to fetch from peer:", peer.id.substring(0, 16))
      }
    }

    return undefined
  }

  private async broadcastDeletion(key: string): Promise<void> {
    await sgnProtocolEngine.broadcast("data", {
      type: "dag-delete",
      key,
      timestamp: Date.now(),
    })
  }

  private startReplication(): void {
    this.replicationInterval = setInterval(async () => {
      // Replicate nodes that might not be fully replicated
      const nodes = Array.from(this.nodes.values()).slice(0, 5)
      for (const node of nodes) {
        await this.replicateNode(node)
      }
    }, 60000) // Every minute
  }

  shutdown(): void {
    if (this.replicationInterval) {
      clearInterval(this.replicationInterval)
    }
  }
}

// Singleton instance
export const distributedDAG = new DistributedDAG()
