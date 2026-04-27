/**
 * Simple distributed storage façade used by the core layer.
 *
 * Three-tier strategy with progressive fallback:
 *   1. `window.localStorage` (persistent, sync, ~5MB cap)
 *   2. `memoryBackup` map (process-lifetime fallback when localStorage
 *      throws — quota exceeded, private mode, SSR, …)
 *   3. In-memory `storage` map kept in lock-step for fast reads
 *
 * Note: there is also a richer IndexedDB-backed `distributedStorage` in
 * `lib/starnet/storage/distributed-storage.ts` used by messaging and apps
 * for replication + TTL. This module is the lighter sibling re-exported
 * via the public barrel for components that just need a key/value store.
 */

import { logger } from "./logger"
import { StorageError } from "./errors"

interface StorageItem {
  key: string
  value: unknown
  timestamp: number
  encrypted: boolean
}

const KEY_PREFIX = "starnet_"

export class DistributedStorage {
  private storage: Map<string, StorageItem> = new Map()
  private memoryBackup: Map<string, unknown> = new Map()

  async setItem(
    key: string,
    value: unknown,
    _options?: { replicate?: boolean },
  ): Promise<void> {
    try {
      const item: StorageItem = {
        key,
        value,
        timestamp: Date.now(),
        encrypted: false,
      }

      if (typeof window !== "undefined" && window.localStorage) {
        try {
          window.localStorage.setItem(`${KEY_PREFIX}${key}`, JSON.stringify(item))
          logger.log(
            "DEBUG",
            "DistributedStorage",
            `Saved to localStorage: ${key}`,
          )
        } catch (e) {
          logger.log(
            "WARN",
            "DistributedStorage",
            `localStorage failed, using memory: ${key}`,
            e,
          )
          this.memoryBackup.set(key, value)
        }
      } else {
        this.memoryBackup.set(key, value)
      }

      this.storage.set(key, item)
    } catch (error) {
      logger.log(
        "ERROR",
        "DistributedStorage",
        `Failed to set item: ${key}`,
        error,
      )
      throw new StorageError(`Failed to save ${key}`, error)
    }
  }

  async getItem(key: string): Promise<unknown> {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          const stored = window.localStorage.getItem(`${KEY_PREFIX}${key}`)
          if (stored) {
            const item = JSON.parse(stored) as StorageItem
            logger.log(
              "DEBUG",
              "DistributedStorage",
              `Retrieved from localStorage: ${key}`,
            )
            return item.value
          }
        } catch (e) {
          logger.log(
            "WARN",
            "DistributedStorage",
            `localStorage read failed: ${key}`,
            e,
          )
        }
      }

      const memValue = this.memoryBackup.get(key)
      if (memValue) {
        logger.log(
          "DEBUG",
          "DistributedStorage",
          `Retrieved from memory: ${key}`,
        )
        return memValue
      }

      const item = this.storage.get(key)
      if (item) {
        logger.log(
          "DEBUG",
          "DistributedStorage",
          `Retrieved from in-memory: ${key}`,
        )
        return item.value
      }

      logger.log("WARN", "DistributedStorage", `Item not found: ${key}`)
      return null
    } catch (error) {
      logger.log(
        "ERROR",
        "DistributedStorage",
        `Failed to get item: ${key}`,
        error,
      )
      throw new StorageError(`Failed to retrieve ${key}`, error)
    }
  }

  async removeItem(key: string): Promise<void> {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(`${KEY_PREFIX}${key}`)
      }
      this.storage.delete(key)
      this.memoryBackup.delete(key)
      logger.log("DEBUG", "DistributedStorage", `Removed item: ${key}`)
    } catch (error) {
      logger.log(
        "ERROR",
        "DistributedStorage",
        `Failed to remove item: ${key}`,
        error,
      )
      throw new StorageError(`Failed to remove ${key}`, error)
    }
  }

  async clear(): Promise<void> {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const keys = Object.keys(window.localStorage)
        keys.forEach((key) => {
          if (key.startsWith(KEY_PREFIX)) {
            window.localStorage.removeItem(key)
          }
        })
      }
      this.storage.clear()
      this.memoryBackup.clear()
      logger.log("INFO", "DistributedStorage", "Storage cleared")
    } catch (error) {
      logger.log(
        "ERROR",
        "DistributedStorage",
        "Failed to clear storage",
        error,
      )
      throw new StorageError("Failed to clear storage", error)
    }
  }
}

/** Process-wide singleton. */
export const distributedStorage = new DistributedStorage()
