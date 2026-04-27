/**
 * Unit tests for the distributed-storage layer.
 *
 * Two surfaces are covered here:
 *   1. The pure `isStorageMessage` discriminated-union type guard.
 *   2. The `storage` compatibility shim (a `localStorage`-style wrapper
 *      around the engine). The engine itself is mocked at the global
 *      vitest setup level, so the shim exercises it through the public
 *      `setItem` / `getItem` / `removeItem` surface.
 */

import { describe, expect, it } from "vitest"
import { storage } from "./distributed-storage"
import {
  isStorageMessage,
  type DeleteMessage,
  type FetchMessage,
  type FetchResponseMessage,
  type ReplicateMessage,
  type StoredItem,
} from "./distributed-storage-types"

const sampleItem: StoredItem = {
  key: "k",
  value: 1,
  hash: "h",
  timestamp: 0,
  ttl: 0,
  replicas: [],
  version: 1,
  signature: "",
}

describe("isStorageMessage / type guard", () => {
  it("accepts each of the four valid message shapes", () => {
    const replicate: ReplicateMessage = { type: "storage-replicate", item: sampleItem }
    const fetchMsg: FetchMessage = {
      type: "storage-fetch",
      key: "k",
      requestId: "req-1",
    }
    const fetchResp: FetchResponseMessage = {
      type: "storage-fetch-response",
      item: sampleItem,
      requestId: "req-1",
    }
    const del: DeleteMessage = { type: "storage-delete", key: "k", timestamp: 0 }

    expect(isStorageMessage(replicate)).toBe(true)
    expect(isStorageMessage(fetchMsg)).toBe(true)
    expect(isStorageMessage(fetchResp)).toBe(true)
    expect(isStorageMessage(del)).toBe(true)
  })

  it("rejects payloads with an unknown `type` field", () => {
    expect(isStorageMessage({ type: "anything-else" })).toBe(false)
    expect(isStorageMessage({ type: "STORAGE-REPLICATE" })).toBe(false) // case-sensitive
  })

  it("rejects non-object payloads (null, primitives, arrays)", () => {
    expect(isStorageMessage(null)).toBe(false)
    expect(isStorageMessage(undefined)).toBe(false)
    expect(isStorageMessage("storage-fetch")).toBe(false)
    expect(isStorageMessage(42)).toBe(false)
    expect(isStorageMessage([])).toBe(false)
  })

  it("rejects objects with no `type` field at all", () => {
    expect(isStorageMessage({})).toBe(false)
    expect(isStorageMessage({ key: "k" })).toBe(false)
  })

  it("narrows the discriminated union for the TS compiler", () => {
    const payload: unknown = { type: "storage-fetch", key: "k" }
    if (isStorageMessage(payload)) {
      // After the guard, `payload` is `StorageMessage`. The compiler
      // should let us switch on `payload.type` and access narrowed fields.
      if (payload.type === "storage-fetch") {
        expect(payload.key).toBe("k")
      }
    } else {
      throw new Error("type guard should have accepted the fetch message")
    }
  })
})

describe("storage compatibility shim", () => {
  it("setItem + getItem round-trips a string", async () => {
    await storage.setItem("hello", "world")
    expect(await storage.getItem("hello")).toBe("world")
  })

  it("getItem returns null for missing keys", async () => {
    expect(await storage.getItem("missing")).toBeNull()
  })

  it("removeItem deletes the key", async () => {
    await storage.setItem("k", "v")
    await storage.removeItem("k")
    expect(await storage.getItem("k")).toBeNull()
  })

  it("setItem accepts an optional TTL without throwing", async () => {
    // The engine is mocked in test/setup.ts, so we only verify the
    // shim's call shape forwards cleanly — not actual TTL expiry.
    await expect(storage.setItem("k", "v", 60_000)).resolves.toBeUndefined()
  })

  it("removeItem on a missing key resolves cleanly", async () => {
    await expect(storage.removeItem("never-set")).resolves.toBeUndefined()
  })
})
