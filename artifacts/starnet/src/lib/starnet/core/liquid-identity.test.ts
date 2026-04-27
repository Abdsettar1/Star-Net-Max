/**
 * Tests for LiquidIdentity — generation, persistence, load, and tier helpers.
 *
 * `distributedStorage` is the light core sibling backed by `localStorage`
 * + an in-memory map (see `core/storage.ts`). Tests reset `localStorage`
 * between cases to prevent identity bleed-through.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  LiquidIdentity,
  liquidIdentity,
  IdentityError,
  distributedStorage,
} from "./index"

const STORAGE_KEY = "starnet_liquid_identity"
const HEX_64 = /^[0-9a-f]{64}$/
const PREFIXED_KEY = `starnet_${STORAGE_KEY}`

beforeEach(async () => {
  // Clear all 3 tiers of the light DistributedStorage (localStorage,
  // memoryBackup, in-memory map). Clearing localStorage alone leaks
  // state across tests via the in-memory tiers.
  await distributedStorage.clear()
  window.localStorage.clear()
})

afterEach(async () => {
  await distributedStorage.clear()
  window.localStorage.clear()
})

describe("LiquidIdentity.generate", () => {
  it("returns a fully-populated identity record", async () => {
    const id = new LiquidIdentity()
    const data = await id.generate()

    expect(data.id).toMatch(HEX_64)
    expect(data.publicKey).toBeTruthy()
    expect(data.encryptionPublicKey).toBeTruthy()
    expect(data.publicKey).not.toBe(data.encryptionPublicKey)
    expect(data.flowBalance).toBe(100)
    expect(data.reputation).toBe(50)
    expect(typeof data.createdAt).toBe("number")
    expect(data.createdAt).toBeLessThanOrEqual(Date.now())
    expect(data.subIdentities).toEqual([])
    expect(data.valueSignature).toBeTruthy()
  })

  it("produces a unique id and unique signing/encryption keys per call", async () => {
    const a = await new LiquidIdentity().generate()
    const b = await new LiquidIdentity().generate()
    expect(a.id).not.toBe(b.id)
    expect(a.publicKey).not.toBe(b.publicKey)
    expect(a.encryptionPublicKey).not.toBe(b.encryptionPublicKey)
    expect(a.valueSignature).not.toBe(b.valueSignature)
  })

  it("makes the generated data accessible via getData()", async () => {
    const id = new LiquidIdentity()
    expect(id.getData()).toBeNull()
    const data = await id.generate()
    expect(id.getData()).toEqual(data)
  })
})

describe("LiquidIdentity.save", () => {
  it("rejects when no identity has been generated", async () => {
    const id = new LiquidIdentity()
    await expect(id.save("pw")).rejects.toBeInstanceOf(IdentityError)
  })

  it("persists a payload containing data + sealed signing/encryption keys", async () => {
    const id = new LiquidIdentity()
    await id.generate()
    await id.save("hunter2")

    const raw = window.localStorage.getItem(PREFIXED_KEY)
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!)
    // The light DistributedStorage wraps payloads as { key, value, ... }
    expect(parsed.value.data.id).toMatch(HEX_64)
    expect(parsed.value.sealedSigningKey.iv).toBeTruthy()
    expect(parsed.value.sealedSigningKey.ciphertext).toBeTruthy()
    expect(parsed.value.sealedEncryptionKey.iv).toBeTruthy()
    expect(parsed.value.sealedEncryptionKey.ciphertext).toBeTruthy()
  })
})

describe("LiquidIdentity.exists", () => {
  it("returns false when nothing is stored", async () => {
    const id = new LiquidIdentity()
    expect(await id.exists()).toBe(false)
  })

  it("returns true after a generate + save round-trip", async () => {
    const id = new LiquidIdentity()
    await id.generate()
    await id.save("pw")
    expect(await id.exists()).toBe(true)
  })

  it("returns false when the persisted blob is structurally invalid", async () => {
    await distributedStorage.setItem(STORAGE_KEY, { junk: true })
    const id = new LiquidIdentity()
    expect(await id.exists()).toBe(false)
  })

  it("returns false when the persisted id is empty", async () => {
    await distributedStorage.setItem(STORAGE_KEY, { data: { id: "" } })
    const id = new LiquidIdentity()
    expect(await id.exists()).toBe(false)
  })
})

describe("LiquidIdentity.load", () => {
  it("rejects when nothing is stored", async () => {
    const id = new LiquidIdentity()
    await expect(id.load()).rejects.toBeInstanceOf(IdentityError)
  })

  it("hydrates the in-memory `data` after a successful load", async () => {
    const writer = new LiquidIdentity()
    const generated = await writer.generate()
    await writer.save("pw")

    const reader = new LiquidIdentity()
    const loaded = await reader.load()
    expect(loaded.id).toBe(generated.id)
    expect(loaded.publicKey).toBe(generated.publicKey)
    expect(reader.getData()?.id).toBe(generated.id)
  })

  it("evicts a corrupt blob when load fails", async () => {
    await distributedStorage.setItem(STORAGE_KEY, { not: "valid" })
    const id = new LiquidIdentity()
    await expect(id.load()).rejects.toBeInstanceOf(IdentityError)
    // Corrupt blob should have been removed so subsequent exists() reports false.
    expect(await id.exists()).toBe(false)
  })
})

describe("LiquidIdentity static helpers", () => {
  it("formatId returns first8 + '...' + last8", () => {
    const id = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    // 8 chars + 3-char ellipsis + 8 chars = 19 chars total
    expect(LiquidIdentity.formatId(id)).toBe("01234567...89abcdef")
    expect(LiquidIdentity.formatId(id)).toHaveLength(19)
  })

  it("calculateLevel divides reputation by 10 and adds 1", () => {
    expect(LiquidIdentity.calculateLevel(0)).toBe(1)
    expect(LiquidIdentity.calculateLevel(9)).toBe(1)
    expect(LiquidIdentity.calculateLevel(10)).toBe(2)
    expect(LiquidIdentity.calculateLevel(50)).toBe(6)
    expect(LiquidIdentity.calculateLevel(99)).toBe(10)
  })

  it("getReputationTitle picks the right Arabic tier per band", () => {
    expect(LiquidIdentity.getReputationTitle(0)).toBe("مواطن جديد")
    expect(LiquidIdentity.getReputationTitle(29)).toBe("مواطن جديد")
    expect(LiquidIdentity.getReputationTitle(30)).toBe("مبتدئ كوني")
    expect(LiquidIdentity.getReputationTitle(45)).toBe("مسافر النجوم")
    expect(LiquidIdentity.getReputationTitle(60)).toBe("رائد الفضاء")
    expect(LiquidIdentity.getReputationTitle(75)).toBe("مستكشف المجرات")
    expect(LiquidIdentity.getReputationTitle(90)).toBe("حارس النجوم")
    expect(LiquidIdentity.getReputationTitle(100)).toBe("حارس النجوم")
  })
})

describe("LiquidIdentity singleton", () => {
  it("is exported as a ready-to-use instance", () => {
    expect(liquidIdentity).toBeInstanceOf(LiquidIdentity)
  })
})
