/**
 * Unit tests for the pure SGN message-crypto helpers.
 * These cover encrypt/decrypt round-trips, sign/verify behaviour, and
 * the nonce / hex utilities.
 */

import { describe, expect, it } from "vitest"
import {
  bytesToHex,
  decryptPayload,
  deriveSharedKey,
  encryptPayload,
  generateNonceHex,
  signString,
} from "./sgn-message-crypto"

describe("sgn-message-crypto / bytesToHex", () => {
  it("encodes bytes as lowercase hex with leading zeros", () => {
    expect(bytesToHex(new Uint8Array([0x00, 0x0f, 0xff, 0x10]))).toBe("000fff10")
  })

  it("returns an empty string for an empty array", () => {
    expect(bytesToHex(new Uint8Array(0))).toBe("")
  })
})

describe("sgn-message-crypto / generateNonceHex", () => {
  it("returns 12 bytes and a 24-char hex string", () => {
    const { bytes, hex } = generateNonceHex()
    expect(bytes.length).toBe(12)
    expect(hex).toHaveLength(24)
    expect(hex).toMatch(/^[0-9a-f]{24}$/)
  })

  it("produces a fresh value on every call (overwhelmingly likely)", () => {
    const a = generateNonceHex().hex
    const b = generateNonceHex().hex
    expect(a).not.toBe(b)
  })
})

describe("sgn-message-crypto / deriveSharedKey", () => {
  it("returns an AES-GCM CryptoKey", async () => {
    const key = await deriveSharedKey("alice-id", "bob-id")
    expect(key.algorithm.name).toBe("AES-GCM")
    expect(key.type).toBe("secret")
  })

  it("deriving with the same pair (in the same order) yields a key that decrypts the same ciphertext", async () => {
    const k1 = await deriveSharedKey("alice", "bob")
    const k2 = await deriveSharedKey("alice", "bob")
    const encrypted = await encryptPayload({ msg: "hi" }, k1)
    const decrypted = await decryptPayload(encrypted, k2)
    expect(decrypted).toEqual({ msg: "hi" })
  })

  it("argument order matters in the current implementation (placeholder, not real ECDH)", async () => {
    // SECURITY NOTE: documented in the source — derived from a hash of
    // (remote + local) so the two sides can agree only if they swap
    // their inputs symmetrically. Locking this behaviour into a test
    // so any future fix is a deliberate change.
    const fromAliceView = await deriveSharedKey("alice", "bob")
    const fromBobView = await deriveSharedKey("bob", "alice")

    // Encrypt with one and try to decrypt with the other — they should differ.
    const ct = await encryptPayload({ msg: "secret" }, fromAliceView)
    await expect(decryptPayload(ct, fromBobView)).rejects.toThrow()
  })
})

describe("sgn-message-crypto / encryptPayload + decryptPayload", () => {
  it("round-trips an arbitrary JSON payload", async () => {
    const key = await deriveSharedKey("a", "b")
    const payload = { type: "data", n: 42, items: [1, 2, 3], nested: { ok: true } }
    const encrypted = await encryptPayload(payload, key)
    const decrypted = await decryptPayload(encrypted, key)
    expect(decrypted).toEqual(payload)
  })

  it("output is base64 (no characters outside the alphabet)", async () => {
    const key = await deriveSharedKey("a", "b")
    const encrypted = await encryptPayload({ x: 1 }, key)
    expect(encrypted).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it("produces different ciphertexts for identical payloads (fresh IV)", async () => {
    const key = await deriveSharedKey("a", "b")
    const a = await encryptPayload({ x: 1 }, key)
    const b = await encryptPayload({ x: 1 }, key)
    expect(a).not.toBe(b)
  })

  it("encryptPayload(_, null) falls back to plain JSON", async () => {
    const out = await encryptPayload({ msg: "plain" }, null)
    expect(out).toBe(JSON.stringify({ msg: "plain" }))
  })

  it("decryption with the wrong key fails", async () => {
    const k1 = await deriveSharedKey("alice", "bob")
    const k2 = await deriveSharedKey("alice", "carol")
    const encrypted = await encryptPayload({ x: 1 }, k1)
    await expect(decryptPayload(encrypted, k2)).rejects.toThrow()
  })
})

describe("sgn-message-crypto / signString", () => {
  it("produces a hex signature whose length matches an ECDSA P-256 raw signature (64 bytes → 128 hex chars)", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const sig = await signString("hello", keyPair.privateKey)
    expect(sig).toHaveLength(128)
    expect(sig).toMatch(/^[0-9a-f]{128}$/)
  })

  it("signature verifies against the matching public key", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const message = "the quick brown fox"
    const sigHex = await signString(message, keyPair.privateKey)

    const sigBytes = new Uint8Array(sigHex.length / 2)
    for (let i = 0; i < sigBytes.length; i++) {
      sigBytes[i] = parseInt(sigHex.slice(i * 2, i * 2 + 2), 16)
    }

    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keyPair.publicKey,
      sigBytes,
      new TextEncoder().encode(message),
    )

    expect(verified).toBe(true)
  })

  it("a different message produces a different signature", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const a = await signString("message A", keyPair.privateKey)
    const b = await signString("message B", keyPair.privateKey)
    expect(a).not.toBe(b)
  })
})
