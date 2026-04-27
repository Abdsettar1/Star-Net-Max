/**
 * Wrapper around the browser's Web Crypto API.
 *
 * Provides identity-flavoured helpers (`generateSigningKeyPair`,
 * `generateEncryptionKeyPair`, `generateIdentityId`), low-level primitives
 * (`hash`, `sign`, `sealPrivateKey`), and binary encoders
 * (`arrayBufferToHex`, `arrayBufferToBase64`).
 *
 * Every method funnels failures through `CryptoError` and the structured
 * logger so the UI surface gets predictable error shapes.
 */

import type { KeyPair } from "./types"
import { logger } from "./logger"
import { CryptoError } from "./errors"

const isBrowser = typeof window !== "undefined"

const PBKDF2_ITERATIONS = 100_000
const AES_KEY_BITS = 256
const AES_IV_BYTES = 12
const PBKDF2_SALT_BYTES = 16
const ID_RANDOM_BYTES = 32

export class CryptoEngine {
  private getCrypto() {
    if (!isBrowser || typeof window.crypto === "undefined") {
      throw new CryptoError("Crypto operations are only available in browser")
    }
    return window.crypto
  }

  async generateSigningKeyPair(): Promise<KeyPair> {
    try {
      const crypto = this.getCrypto()
      const keyPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
      )

      const publicKeyRaw = await crypto.subtle.exportKey("spki", keyPair.publicKey)
      const privateKeyRaw = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)

      logger.log("DEBUG", "CryptoEngine", "Generated signing key pair")

      return {
        publicKey: keyPair.publicKey,
        privateKey: keyPair.privateKey,
        publicKeyRaw,
        privateKeyRaw,
      }
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to generate signing key pair", error)
      throw new CryptoError("Failed to generate signing key pair", error)
    }
  }

  async generateEncryptionKeyPair(): Promise<KeyPair> {
    try {
      const crypto = this.getCrypto()
      const keyPair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveKey", "deriveBits"],
      )

      const publicKeyRaw = await crypto.subtle.exportKey("spki", keyPair.publicKey)
      const privateKeyRaw = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)

      logger.log("DEBUG", "CryptoEngine", "Generated encryption key pair")

      return {
        publicKey: keyPair.publicKey,
        privateKey: keyPair.privateKey,
        publicKeyRaw,
        privateKeyRaw,
      }
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to generate encryption key pair", error)
      throw new CryptoError("Failed to generate encryption key pair", error)
    }
  }

  async generateIdentityId(): Promise<string> {
    try {
      const crypto = this.getCrypto()
      const randomBytes = crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))
      const hashBuffer = await crypto.subtle.digest("SHA-256", randomBytes)
      const id = this.arrayBufferToHex(hashBuffer)
      logger.log("DEBUG", "CryptoEngine", "Generated identity ID")
      return id
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to generate identity ID", error)
      throw new CryptoError("Failed to generate identity ID", error)
    }
  }

  async hash(data: string): Promise<string> {
    try {
      const crypto = this.getCrypto()
      const encoder = new TextEncoder()
      const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(data))
      return this.arrayBufferToHex(hashBuffer)
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to hash data", error)
      throw new CryptoError("Failed to hash data", error)
    }
  }

  async sign(message: string, privateKey: CryptoKey): Promise<ArrayBuffer> {
    try {
      const crypto = this.getCrypto()
      const encoder = new TextEncoder()
      const signature = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        privateKey,
        encoder.encode(message),
      )
      logger.log("DEBUG", "CryptoEngine", "Signed message")
      return signature
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to sign message", error)
      throw new CryptoError("Failed to sign message", error)
    }
  }

  async sealPrivateKey(
    privateKeyRaw: ArrayBuffer,
    password: string,
  ): Promise<{ iv: Uint8Array; ciphertext: ArrayBuffer }> {
    try {
      const crypto = this.getCrypto()
      const encoder = new TextEncoder()
      const passwordKey = await crypto.subtle.importKey(
        "raw",
        encoder.encode(password),
        "PBKDF2",
        false,
        ["deriveKey"],
      )

      const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES))
      const derivedKey = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        passwordKey,
        { name: "AES-GCM", length: AES_KEY_BITS },
        false,
        ["encrypt", "decrypt"],
      )

      const iv = crypto.getRandomValues(new Uint8Array(AES_IV_BYTES))
      const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        derivedKey,
        privateKeyRaw,
      )

      // Pack salt + iv together so unseal can recover both. Note: the AES-GCM
      // operation only used the 12-byte iv, but we persist salt+iv for the
      // KDF derivation to be reproducible at unseal time.
      const combined = new Uint8Array(salt.length + iv.length)
      combined.set(salt, 0)
      combined.set(iv, salt.length)

      logger.log("DEBUG", "CryptoEngine", "Sealed private key")

      return { iv: combined, ciphertext }
    } catch (error) {
      logger.log("ERROR", "CryptoEngine", "Failed to seal private key", error)
      throw new CryptoError("Failed to seal private key", error)
    }
  }

  arrayBufferToHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  }

  arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer)
    let binary = ""
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i])
    }
    return btoa(binary)
  }
}

/** Process-wide singleton. */
export const cryptoEngine = new CryptoEngine()
