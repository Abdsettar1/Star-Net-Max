/**
 * Unit tests for the pure SGN message-crypto helpers.
 *
 * Coverage:
 *   - hex / nonce utilities
 *   - real ECDH(P-256) + HKDF-SHA-256 key agreement (`deriveSharedKeyEcdh`)
 *   - the explicit *provisional* key used during the bootstrap window
 *     (`deriveProvisionalKey`)
 *   - encrypt / decrypt round-trip
 *   - sign / verify round-trip (`signString` + `verifySignature`)
 */

import { describe, expect, it } from "vitest"
import {
  bytesToHex,
  decryptPayload,
  deriveProvisionalKey,
  deriveSharedKeyEcdh,
  encryptPayload,
  exportEcdhPublicKey,
  generateEcdhKeyPair,
  generateNonceHex,
  hexToBytes,
  importEcdhPublicKey,
  signString,
  verifySignature,
} from "./sgn-message-crypto"

describe("sgn-message-crypto / bytesToHex + hexToBytes", () => {
  it("encodes bytes as lowercase hex with leading zeros", () => {
    expect(bytesToHex(new Uint8Array([0x00, 0x0f, 0xff, 0x10]))).toBe("000fff10")
  })

  it("returns an empty string for an empty array", () => {
    expect(bytesToHex(new Uint8Array(0))).toBe("")
  })

  it("hexToBytes is the inverse of bytesToHex", () => {
    const bytes = new Uint8Array([0, 1, 2, 0xfe, 0xff])
    expect(Array.from(hexToBytes(bytesToHex(bytes)))).toEqual(Array.from(bytes))
  })

  it("hexToBytes rejects odd-length input", () => {
    expect(() => hexToBytes("abc")).toThrow()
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

describe("sgn-message-crypto / deriveSharedKeyEcdh — real key agreement", () => {
  it("two peers derive the same AES-GCM session key from each other's ECDH public key", async () => {
    const alice = await generateEcdhKeyPair()
    const bob = await generateEcdhKeyPair()

    const aliceSide = await deriveSharedKeyEcdh(alice.privateKey, bob.publicKey)
    const bobSide = await deriveSharedKeyEcdh(bob.privateKey, alice.publicKey)

    // Demonstrate equality by encrypt-on-one-side / decrypt-on-the-other.
    const ct = await encryptPayload({ msg: "hello over ECDH" }, aliceSide)
    const pt = await decryptPayload(ct, bobSide)
    expect(pt).toEqual({ msg: "hello over ECDH" })
  })

  it("a different counterparty produces a different key (cannot decrypt)", async () => {
    const alice = await generateEcdhKeyPair()
    const bob = await generateEcdhKeyPair()
    const carol = await generateEcdhKeyPair()

    const aliceWithBob = await deriveSharedKeyEcdh(alice.privateKey, bob.publicKey)
    const aliceWithCarol = await deriveSharedKeyEcdh(alice.privateKey, carol.publicKey)

    const ct = await encryptPayload({ x: 1 }, aliceWithBob)
    await expect(decryptPayload(ct, aliceWithCarol)).rejects.toThrow()
  })

  it("public keys round-trip through raw export/import", async () => {
    const kp = await generateEcdhKeyPair()
    const exported = await exportEcdhPublicKey(kp.publicKey)
    expect(exported).toMatch(/^[0-9a-f]+$/)
    const reimported = await importEcdhPublicKey(exported)

    // Fresh peer derives a key against the *re-imported* public key —
    // it should match the one derived against the original key.
    const peer = await generateEcdhKeyPair()
    const k1 = await deriveSharedKeyEcdh(peer.privateKey, kp.publicKey)
    const k2 = await deriveSharedKeyEcdh(peer.privateKey, reimported)
    const ct = await encryptPayload({ check: true }, k1)
    const pt = await decryptPayload(ct, k2)
    expect(pt).toEqual({ check: true })
  })
})

describe("sgn-message-crypto / deriveProvisionalKey — bootstrap-only fallback", () => {
  it("returns an AES-GCM CryptoKey", async () => {
    const key = await deriveProvisionalKey("alice", "bob")
    expect(key.algorithm.name).toBe("AES-GCM")
    expect(key.type).toBe("secret")
  })

  it("local peer A and remote peer B agree when each side calls (local, remote)", async () => {
    // The convention is `(local, remote)` on both ends — the function
    // concatenates `remote + local` internally so the two peers see the
    // same input bytes.
    const aliceSide = await deriveProvisionalKey("alice", "bob")
    const bobSide = await deriveProvisionalKey("bob", "alice")

    const ct = await encryptPayload({ msg: "provisional" }, aliceSide)
    const pt = await decryptPayload(ct, bobSide)
    expect(pt).toEqual({ msg: "provisional" })
  })
})

describe("sgn-message-crypto / encryptPayload + decryptPayload", () => {
  it("round-trips an arbitrary JSON payload", async () => {
    const kp = await generateEcdhKeyPair()
    const peer = await generateEcdhKeyPair()
    const key = await deriveSharedKeyEcdh(kp.privateKey, peer.publicKey)
    const payload = { type: "data", n: 42, items: [1, 2, 3], nested: { ok: true } }
    const encrypted = await encryptPayload(payload, key)
    const decrypted = await decryptPayload(encrypted, key)
    expect(decrypted).toEqual(payload)
  })

  it("output is base64 (no characters outside the alphabet)", async () => {
    const key = await deriveProvisionalKey("a", "b")
    const encrypted = await encryptPayload({ x: 1 }, key)
    expect(encrypted).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it("produces different ciphertexts for identical payloads (fresh IV)", async () => {
    const key = await deriveProvisionalKey("a", "b")
    const a = await encryptPayload({ x: 1 }, key)
    const b = await encryptPayload({ x: 1 }, key)
    expect(a).not.toBe(b)
  })

  it("encryptPayload(_, null) falls back to plain JSON", async () => {
    const out = await encryptPayload({ msg: "plain" }, null)
    expect(out).toBe(JSON.stringify({ msg: "plain" }))
  })

  it("decryption with the wrong key fails", async () => {
    const k1 = await deriveProvisionalKey("alice", "bob")
    const k2 = await deriveProvisionalKey("alice", "carol")
    const encrypted = await encryptPayload({ x: 1 }, k1)
    await expect(decryptPayload(encrypted, k2)).rejects.toThrow()
  })
})

describe("sgn-message-crypto / signString + verifySignature", () => {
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

  it("verifySignature returns true for a matching public key", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const message = "the quick brown fox"
    const sigHex = await signString(message, keyPair.privateKey)
    const ok = await verifySignature(message, sigHex, keyPair.publicKey)
    expect(ok).toBe(true)
  })

  it("verifySignature returns false for a tampered message", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const sigHex = await signString("original", keyPair.privateKey)
    const ok = await verifySignature("tampered", sigHex, keyPair.publicKey)
    expect(ok).toBe(false)
  })

  it("verifySignature returns false on malformed hex (no throw)", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )
    const ok = await verifySignature("msg", "not-hex", keyPair.publicKey)
    expect(ok).toBe(false)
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
