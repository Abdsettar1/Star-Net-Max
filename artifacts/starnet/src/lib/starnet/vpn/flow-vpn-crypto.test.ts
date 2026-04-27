/**
 * Unit tests for the pure FlowVPN onion-layer crypto helpers.
 * These exercise the raw WebCrypto pipeline that the engine relies on,
 * without requiring a full circuit to be built.
 */

import { describe, expect, it } from "vitest"
import {
  aesDecrypt,
  aesEncrypt,
  concat,
  fingerprintFromKey,
  generateHopKeys,
  hex,
  packLayer,
  rsaUnwrapAesKey,
  rsaWrapAesKey,
  toAB,
  unpackLayer,
} from "./flow-vpn-crypto"

describe("flow-vpn-crypto / low-level helpers", () => {
  it("hex() encodes bytes as lowercase hex", () => {
    const buf = new Uint8Array([0x00, 0xff, 0xab, 0x10]).buffer
    expect(hex(buf)).toBe("00ffab10")
  })

  it("toAB() copies into a fresh ArrayBuffer with the same content", () => {
    const u8 = new Uint8Array([1, 2, 3, 4, 5])
    const ab = toAB(u8)
    expect(ab).toBeInstanceOf(ArrayBuffer)
    expect(ab.byteLength).toBe(5)
    expect(Array.from(new Uint8Array(ab))).toEqual([1, 2, 3, 4, 5])
    // Mutating the source must not affect the copy.
    u8[0] = 99
    expect(new Uint8Array(ab)[0]).toBe(1)
  })

  it("concat() joins multiple byte arrays in order", () => {
    const out = concat(
      new Uint8Array([1, 2]),
      new Uint8Array([3, 4, 5]),
      new Uint8Array([6]),
    )
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it("concat() with zero arrays returns an empty Uint8Array", () => {
    expect(concat().length).toBe(0)
  })

  it("fingerprintFromKey() returns a 16-char uppercase-hex digest of the SPKI input", async () => {
    const spki = new Uint8Array([0xde, 0xad, 0xbe, 0xef]).buffer
    const fp = await fingerprintFromKey(spki)
    expect(fp).toHaveLength(16)
    expect(fp).toMatch(/^[0-9A-F]{16}$/)
    // Same input → same digest (deterministic).
    expect(await fingerprintFromKey(spki)).toBe(fp)
  })

  it("fingerprintFromKey() differs for different SPKI bytes", async () => {
    const a = await fingerprintFromKey(new Uint8Array([1]).buffer)
    const b = await fingerprintFromKey(new Uint8Array([2]).buffer)
    expect(a).not.toBe(b)
  })
})

describe("flow-vpn-crypto / AES-GCM round trip", () => {
  it("encrypts then decrypts an arbitrary payload back to the original bytes", async () => {
    const { symmetricKey } = await generateHopKeys()
    const plaintext = new TextEncoder().encode("hello onion")

    const ciphertext = await aesEncrypt(symmetricKey, plaintext)
    expect(ciphertext.length).toBeGreaterThan(plaintext.length) // IV + tag overhead

    const decrypted = await aesDecrypt(symmetricKey, ciphertext)
    expect(new TextDecoder().decode(decrypted)).toBe("hello onion")
  })

  it("produces different ciphertexts for the same plaintext (fresh IV each call)", async () => {
    const { symmetricKey } = await generateHopKeys()
    const pt = new TextEncoder().encode("repeat me")

    const a = await aesEncrypt(symmetricKey, pt)
    const b = await aesEncrypt(symmetricKey, pt)

    expect(Array.from(a)).not.toEqual(Array.from(b))
  })

  it("decryption fails when the wrong key is used", async () => {
    const k1 = await generateHopKeys()
    const k2 = await generateHopKeys()
    const ct = await aesEncrypt(k1.symmetricKey, new Uint8Array([1, 2, 3]))

    await expect(aesDecrypt(k2.symmetricKey, ct)).rejects.toThrow()
  })
})

describe("flow-vpn-crypto / RSA-OAEP wrap of AES key", () => {
  it("wrap then unwrap recovers an equivalent AES key", async () => {
    const { publicKey, privateKey, symmetricKey } = await generateHopKeys()
    const wrapped = await rsaWrapAesKey(publicKey, symmetricKey)

    expect(wrapped.length).toBeGreaterThan(0)

    const unwrapped = await rsaUnwrapAesKey(privateKey, wrapped)

    // Use the unwrapped key to decrypt something the original encrypted.
    const ct = await aesEncrypt(symmetricKey, new TextEncoder().encode("payload"))
    const pt = await aesDecrypt(unwrapped, ct)
    expect(new TextDecoder().decode(pt)).toBe("payload")
  })

  it("unwrap with the wrong private key fails", async () => {
    const k1 = await generateHopKeys()
    const k2 = await generateHopKeys()
    const wrapped = await rsaWrapAesKey(k1.publicKey, k1.symmetricKey)

    await expect(rsaUnwrapAesKey(k2.privateKey, wrapped)).rejects.toThrow()
  })
})

describe("flow-vpn-crypto / layer pack ↔ unpack", () => {
  it("packLayer / unpackLayer round-trip preserves both fields", () => {
    const wrappedKey = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd])
    const ciphertext = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const packed = packLayer(wrappedKey, ciphertext)
    const { wrappedKey: w, ciphertext: c } = unpackLayer(packed)

    expect(Array.from(w)).toEqual(Array.from(wrappedKey))
    expect(Array.from(c)).toEqual(Array.from(ciphertext))
  })

  it("packLayer prepends a 2-byte big-endian length header", () => {
    const wrappedKey = new Uint8Array(258) // 0x0102 BE
    const packed = packLayer(wrappedKey, new Uint8Array([0x99]))

    expect(packed[0]).toBe(0x01)
    expect(packed[1]).toBe(0x02)
    expect(packed.length).toBe(2 + 258 + 1)
    expect(packed[packed.length - 1]).toBe(0x99)
  })

  it("handles an empty ciphertext", () => {
    const wrappedKey = new Uint8Array([0x42])
    const packed = packLayer(wrappedKey, new Uint8Array(0))
    const { wrappedKey: w, ciphertext: c } = unpackLayer(packed)

    expect(Array.from(w)).toEqual([0x42])
    expect(c.length).toBe(0)
  })
})

describe("flow-vpn-crypto / generateHopKeys", () => {
  it("returns a usable RSA-OAEP keypair, an AES-GCM key, and a 16-char fingerprint", async () => {
    const { publicKey, privateKey, symmetricKey, fingerprint } = await generateHopKeys()

    expect(publicKey.algorithm.name).toBe("RSA-OAEP")
    expect(privateKey.algorithm.name).toBe("RSA-OAEP")
    expect(symmetricKey.algorithm.name).toBe("AES-GCM")
    expect(fingerprint).toHaveLength(16)
    expect(fingerprint).toMatch(/^[0-9A-F]{16}$/)
  })

  it("produces a fresh fingerprint per call", async () => {
    const a = await generateHopKeys()
    const b = await generateHopKeys()
    expect(a.fingerprint).not.toBe(b.fingerprint)
  })
})
