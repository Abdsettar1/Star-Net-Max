/**
 * Tests for the CryptoEngine wrapper around Web Crypto.
 *
 * Runs under jsdom + Node's `webcrypto` polyfill (installed in
 * `src/test/setup.ts`).
 */

import { describe, expect, it } from "vitest"
import { CryptoEngine, cryptoEngine } from "./crypto-engine"
import { CryptoError } from "./errors"

const HEX_64 = /^[0-9a-f]{64}$/
const BASE64 = /^[A-Za-z0-9+/=]+$/

describe("CryptoEngine.generateIdentityId", () => {
  it("returns a 64-char lowercase hex string (SHA-256 output)", async () => {
    const id = await cryptoEngine.generateIdentityId()
    expect(id).toMatch(HEX_64)
  })

  it("returns a unique value per call", async () => {
    const ids = await Promise.all(
      Array.from({ length: 25 }, () => cryptoEngine.generateIdentityId()),
    )
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe("CryptoEngine.hash", () => {
  it("is deterministic for the same input", async () => {
    const a = await cryptoEngine.hash("hello world")
    const b = await cryptoEngine.hash("hello world")
    expect(a).toBe(b)
  })

  it("changes when input changes by a single character", async () => {
    const a = await cryptoEngine.hash("hello world")
    const b = await cryptoEngine.hash("hello worle")
    expect(a).not.toBe(b)
  })

  it("returns 64 hex chars (SHA-256)", async () => {
    const h = await cryptoEngine.hash("anything")
    expect(h).toMatch(HEX_64)
  })

  it("matches the published SHA-256 of an empty string", async () => {
    expect(await cryptoEngine.hash("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    )
  })

  it("matches the published SHA-256 of 'abc'", async () => {
    expect(await cryptoEngine.hash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    )
  })
})

describe("CryptoEngine.generateSigningKeyPair", () => {
  it("returns ECDSA keys plus exported raw buffers", async () => {
    const kp = await cryptoEngine.generateSigningKeyPair()
    expect(kp.publicKey).toBeDefined()
    expect(kp.privateKey).toBeDefined()
    expect(kp.publicKeyRaw.byteLength).toBeGreaterThan(0)
    expect(kp.privateKeyRaw.byteLength).toBeGreaterThan(0)
    // ECDSA P-256 SPKI public key is ~91 bytes; PKCS8 private key is ~138.
    // Use loose bounds so tweaks to the algorithm don't make the test brittle.
    expect(kp.publicKeyRaw.byteLength).toBeGreaterThan(50)
    expect(kp.privateKeyRaw.byteLength).toBeGreaterThan(50)
  })
})

describe("CryptoEngine.sign", () => {
  it("produces a non-empty signature whose verify() succeeds", async () => {
    const kp = await cryptoEngine.generateSigningKeyPair()
    const message = "the quick brown fox"
    const signature = await cryptoEngine.sign(message, kp.privateKey)

    expect(signature.byteLength).toBeGreaterThan(0)

    const ok = await window.crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      kp.publicKey,
      signature,
      new TextEncoder().encode(message),
    )
    expect(ok).toBe(true)
  })

  it("verify() fails when the message is tampered", async () => {
    const kp = await cryptoEngine.generateSigningKeyPair()
    const signature = await cryptoEngine.sign("alpha", kp.privateKey)

    const ok = await window.crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      kp.publicKey,
      signature,
      new TextEncoder().encode("ALPHA"),
    )
    expect(ok).toBe(false)
  })

  it("verify() fails for a signature produced by a different key", async () => {
    const kpA = await cryptoEngine.generateSigningKeyPair()
    const kpB = await cryptoEngine.generateSigningKeyPair()
    const signature = await cryptoEngine.sign("payload", kpA.privateKey)

    const ok = await window.crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      kpB.publicKey,
      signature,
      new TextEncoder().encode("payload"),
    )
    expect(ok).toBe(false)
  })

  it("wraps SubtleCrypto failures in CryptoError", async () => {
    // ECDH key cannot sign — SubtleCrypto.sign rejects with InvalidAccessError
    const ecdh = await cryptoEngine.generateEncryptionKeyPair()
    await expect(
      cryptoEngine.sign("data", ecdh.privateKey),
    ).rejects.toBeInstanceOf(CryptoError)
  })
})

describe("CryptoEngine.generateEncryptionKeyPair", () => {
  it("returns ECDH keys with raw exports", async () => {
    const kp = await cryptoEngine.generateEncryptionKeyPair()
    expect(kp.publicKey).toBeDefined()
    expect(kp.privateKey).toBeDefined()
    expect(kp.publicKeyRaw.byteLength).toBeGreaterThan(0)
    expect(kp.privateKeyRaw.byteLength).toBeGreaterThan(0)
  })
})

describe("CryptoEngine.sealPrivateKey", () => {
  it("returns AES-GCM ciphertext and a 28-byte salt+iv blob", async () => {
    const kp = await cryptoEngine.generateSigningKeyPair()
    const sealed = await cryptoEngine.sealPrivateKey(kp.privateKeyRaw, "hunter2")
    // 16 bytes PBKDF2 salt + 12 bytes AES-GCM IV
    expect(sealed.iv.byteLength).toBe(28)
    expect(sealed.ciphertext.byteLength).toBeGreaterThan(0)
  })

  it("uses a fresh salt + iv per call (output differs even with same input)", async () => {
    const kp = await cryptoEngine.generateSigningKeyPair()
    const a = await cryptoEngine.sealPrivateKey(kp.privateKeyRaw, "pw")
    const b = await cryptoEngine.sealPrivateKey(kp.privateKeyRaw, "pw")
    expect(Array.from(a.iv).join(",")).not.toBe(Array.from(b.iv).join(","))
  })
})

describe("CryptoEngine encoders", () => {
  it("arrayBufferToHex returns lowercase hex of the right length", () => {
    const buf = new Uint8Array([0xde, 0xad, 0xbe, 0xef]).buffer
    expect(cryptoEngine.arrayBufferToHex(buf)).toBe("deadbeef")
  })

  it("arrayBufferToBase64 round-trips back through atob", () => {
    const original = new Uint8Array([1, 2, 3, 4, 5, 0xff, 0x00, 0x80])
    const encoded = cryptoEngine.arrayBufferToBase64(original.buffer)
    expect(encoded).toMatch(BASE64)

    const decoded = atob(encoded)
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i)
    expect(Array.from(bytes)).toEqual(Array.from(original))
  })

  it("arrayBufferToHex on an empty buffer returns an empty string", () => {
    expect(cryptoEngine.arrayBufferToHex(new ArrayBuffer(0))).toBe("")
  })
})

describe("CryptoEngine class", () => {
  it("is independently constructible (not just the singleton)", async () => {
    const local = new CryptoEngine()
    const id = await local.generateIdentityId()
    expect(id).toMatch(HEX_64)
  })
})
