/**
 * Liquid Identity — generation, sealed persistence, and load.
 *
 * Generates an ECDSA signing keypair + ECDH encryption keypair, signs a
 * value-protocol acceptance statement, and stores the encrypted private
 * keys in `distributedStorage` keyed by `starnet_liquid_identity`.
 *
 * Static helpers expose UI-facing reputation tier / id-formatting logic.
 */

import type { KeyPair, LiquidIdentityData } from "./types"
import { logger } from "./logger"
import { IdentityError } from "./errors"
import { cryptoEngine } from "./crypto-engine"
import { distributedStorage } from "./storage"

const isBrowser = typeof window !== "undefined"

const STORAGE_KEY = "starnet_liquid_identity"
const INITIAL_FLOW_BALANCE = 100
const INITIAL_REPUTATION = 50.0

interface SealedKeyPayload {
  iv: string
  ciphertext: string
}

interface PersistedIdentity {
  data: LiquidIdentityData
  sealedSigningKey: SealedKeyPayload
  sealedEncryptionKey: SealedKeyPayload
}

function isPersistedIdentity(value: unknown): value is PersistedIdentity {
  if (!value || typeof value !== "object") return false
  const v = value as { data?: { id?: unknown } }
  return (
    !!v.data &&
    typeof v.data === "object" &&
    typeof v.data.id === "string" &&
    v.data.id.length > 0
  )
}

export class LiquidIdentity {
  private data: LiquidIdentityData | null = null
  private signingKeyPair: KeyPair | null = null
  private encryptionKeyPair: KeyPair | null = null

  async generate(): Promise<LiquidIdentityData> {
    try {
      logger.log("INFO", "LiquidIdentity", "Starting identity generation")

      const id = await cryptoEngine.generateIdentityId()
      logger.log("DEBUG", "LiquidIdentity", `Generated ID: ${id}`)

      this.signingKeyPair = await cryptoEngine.generateSigningKeyPair()
      logger.log("DEBUG", "LiquidIdentity", "Generated signing key pair")

      this.encryptionKeyPair = await cryptoEngine.generateEncryptionKeyPair()
      logger.log("DEBUG", "LiquidIdentity", "Generated encryption key pair")

      const valueStatement = `I accept the StarNet Value Protocol. ID: ${id}. Time: ${Date.now()}`
      const valueSignatureBuffer = await cryptoEngine.sign(
        valueStatement,
        this.signingKeyPair.privateKey,
      )
      const valueSignature = cryptoEngine.arrayBufferToBase64(valueSignatureBuffer)
      logger.log("DEBUG", "LiquidIdentity", "Created value signature")

      this.data = {
        id,
        publicKey: cryptoEngine.arrayBufferToBase64(this.signingKeyPair.publicKeyRaw),
        encryptionPublicKey: cryptoEngine.arrayBufferToBase64(
          this.encryptionKeyPair.publicKeyRaw,
        ),
        flowBalance: INITIAL_FLOW_BALANCE,
        reputation: INITIAL_REPUTATION,
        createdAt: Date.now(),
        subIdentities: [],
        valueSignature,
      }

      logger.log("INFO", "LiquidIdentity", `Identity generated successfully: ${id}`)
      return this.data
    } catch (error) {
      logger.log("ERROR", "LiquidIdentity", "Failed to generate identity", error)
      throw new IdentityError("Failed to generate identity", error)
    }
  }

  async save(password: string): Promise<void> {
    try {
      if (!this.data || !this.signingKeyPair || !this.encryptionKeyPair) {
        throw new IdentityError("No identity to save - identity not generated yet")
      }

      logger.log("INFO", "LiquidIdentity", "Starting identity save")

      const sealedSigningKey = await cryptoEngine.sealPrivateKey(
        this.signingKeyPair.privateKeyRaw,
        password,
      )
      const sealedEncryptionKey = await cryptoEngine.sealPrivateKey(
        this.encryptionKeyPair.privateKeyRaw,
        password,
      )

      logger.log("DEBUG", "LiquidIdentity", "Sealed private keys")

      const storageData: PersistedIdentity = {
        data: this.data,
        sealedSigningKey: {
          iv: cryptoEngine.arrayBufferToBase64(sealedSigningKey.iv.buffer as ArrayBuffer),
          ciphertext: cryptoEngine.arrayBufferToBase64(sealedSigningKey.ciphertext),
        },
        sealedEncryptionKey: {
          iv: cryptoEngine.arrayBufferToBase64(sealedEncryptionKey.iv.buffer as ArrayBuffer),
          ciphertext: cryptoEngine.arrayBufferToBase64(sealedEncryptionKey.ciphertext),
        },
      }

      await distributedStorage.setItem(STORAGE_KEY, storageData, { replicate: true })
      logger.log("INFO", "LiquidIdentity", `Identity saved successfully: ${this.data.id}`)
    } catch (error) {
      logger.log("ERROR", "LiquidIdentity", "Failed to save identity", error)
      throw new IdentityError("Failed to save identity", error)
    }
  }

  async load(): Promise<LiquidIdentityData> {
    try {
      if (!isBrowser) {
        throw new IdentityError("Cannot load identity outside browser")
      }

      logger.log("INFO", "LiquidIdentity", "Starting identity load")

      const stored = await distributedStorage.getItem(STORAGE_KEY)
      if (!stored) {
        throw new IdentityError("No identity found in storage")
      }

      if (!isPersistedIdentity(stored)) {
        throw new IdentityError("Invalid identity data structure")
      }

      const loaded = stored.data
      this.data = loaded
      logger.log("INFO", "LiquidIdentity", `Identity loaded successfully: ${loaded.id}`)
      return loaded
    } catch (error) {
      logger.log("ERROR", "LiquidIdentity", "Failed to load identity", error)
      // Corrupt blobs are evicted so the next launch falls back to "generate"
      await distributedStorage.removeItem(STORAGE_KEY)
      throw new IdentityError("Failed to load identity", error)
    }
  }

  async exists(): Promise<boolean> {
    try {
      if (!isBrowser) return false
      const stored = await distributedStorage.getItem(STORAGE_KEY)
      const exists = isPersistedIdentity(stored)
      logger.log("DEBUG", "LiquidIdentity", `Identity exists: ${exists}`)
      return exists
    } catch (error) {
      logger.log("WARN", "LiquidIdentity", "Error checking identity existence", error)
      return false
    }
  }

  getData(): LiquidIdentityData | null {
    return this.data
  }

  static formatId(id: string): string {
    return `${id.substring(0, 8)}...${id.substring(id.length - 8)}`
  }

  static calculateLevel(reputation: number): number {
    return Math.floor(reputation / 10) + 1
  }

  static getReputationTitle(reputation: number): string {
    if (reputation >= 90) return "حارس النجوم"
    if (reputation >= 75) return "مستكشف المجرات"
    if (reputation >= 60) return "رائد الفضاء"
    if (reputation >= 45) return "مسافر النجوم"
    if (reputation >= 30) return "مبتدئ كوني"
    return "مواطن جديد"
  }
}

/** Process-wide singleton. */
export const liquidIdentity = new LiquidIdentity()
