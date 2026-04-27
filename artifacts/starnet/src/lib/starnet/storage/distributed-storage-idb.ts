/**
 * Tiny promisified `IndexedDB` wrapper used by the distributed
 * storage engine. Falls back to no-op when `indexedDB` is unavailable
 * (Node, SSR, jsdom without the polyfill).
 */

import { logger } from "../core"
import {
  IDB_DB_NAME,
  IDB_DB_VERSION,
  IDB_STORE_NAME,
  type StoredItem,
} from "./distributed-storage-types"

export class IndexedDBAdapter {
  private db: IDBDatabase | null = null

  async open(): Promise<void> {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") {
      logger.log("WARN", "IndexedDB", "Not available in this environment")
      return
    }

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        this.db = request.result
        resolve()
      }

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result

        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: "key" })
          store.createIndex("timestamp", "timestamp", { unique: false })
          store.createIndex("ttl", "ttl", { unique: false })
          store.createIndex("hash", "hash", { unique: false })
        }
      }
    })
  }

  async get(key: string): Promise<StoredItem | undefined> {
    if (!this.db) return undefined
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction([IDB_STORE_NAME], "readonly")
      const store = tx.objectStore(IDB_STORE_NAME)
      const request = store.get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async put(item: StoredItem): Promise<void> {
    if (!this.db) return
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction([IDB_STORE_NAME], "readwrite")
      const store = tx.objectStore(IDB_STORE_NAME)
      const request = store.put(item)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
  }

  async delete(key: string): Promise<void> {
    if (!this.db) return
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction([IDB_STORE_NAME], "readwrite")
      const store = tx.objectStore(IDB_STORE_NAME)
      const request = store.delete(key)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
  }

  async getAll(): Promise<StoredItem[]> {
    if (!this.db) return []
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction([IDB_STORE_NAME], "readonly")
      const store = tx.objectStore(IDB_STORE_NAME)
      const request = store.getAll()
      request.onsuccess = () => resolve(request.result || [])
      request.onerror = () => reject(request.error)
    })
  }

  async clear(): Promise<void> {
    if (!this.db) return
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction([IDB_STORE_NAME], "readwrite")
      const store = tx.objectStore(IDB_STORE_NAME)
      const request = store.clear()
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
  }
}
