/**
 * Encrypted file vault built on top of `distributedStorage`.
 *
 * Files are read in the browser, encrypted with AES-GCM using a key
 * derived from the user's identity, then persisted as base64 inside the
 * distributed storage layer (which already replicates to peers).
 *
 * Each file is stored as two records:
 *   - `enc_file_meta::<id>`  → small metadata blob (always loaded)
 *   - `enc_file_blob::<id>`  → encrypted ciphertext (loaded on demand)
 *
 * The key derivation is deterministic per identity, so reloading the
 * same identity recovers the vault without any extra password prompt.
 * For higher-value data, callers can pass a custom passphrase to
 * derive a key independent from the identity material.
 */

import { logger } from "../core"
import { distributedStorage } from "./distributed-storage"

export interface EncryptedFileMeta {
  id: string
  name: string
  mimeType: string
  size: number
  iv: string
  createdAt: number
  /** SHA-256 of the plaintext, hex encoded — for integrity checks. */
  contentHash?: string
}

export interface DecryptedFile {
  meta: EncryptedFileMeta
  blob: Blob
}

const META_INDEX_KEY = "enc_files_index"
const META_PREFIX = "enc_file_meta::"
const BLOB_PREFIX = "enc_file_blob::"
const TTL_MS = 365 * 24 * 60 * 60 * 1000

/* ──────────────────────────────────────────────────────────────── */
/* Helpers                                                          */
/* ──────────────────────────────────────────────────────────────── */

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode("starnet-vault-v1"),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

function uniqueId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/* ──────────────────────────────────────────────────────────────── */
/* Engine                                                           */
/* ──────────────────────────────────────────────────────────────── */

class EncryptedStorageEngine {
  private currentSecret = ""
  private keyCache = new WeakMap<object, CryptoKey>()
  private secretMarker: { ref: object } | null = null

  /**
   * Bind the engine to the active identity. The identity id is mixed
   * into the per-vault key derivation; you can pass a stronger secret
   * (e.g. unlock password) for vaults that hold sensitive material.
   */
  setSecret(secret: string): void {
    this.currentSecret = secret
    this.secretMarker = { ref: {} }
  }

  private async key(): Promise<CryptoKey> {
    if (!this.currentSecret) {
      throw new Error("Encrypted storage not initialised — call setSecret first")
    }
    if (!this.secretMarker) this.secretMarker = { ref: {} }
    const cached = this.keyCache.get(this.secretMarker.ref)
    if (cached) return cached
    const k = await deriveKey(this.currentSecret)
    this.keyCache.set(this.secretMarker.ref, k)
    return k
  }

  // ============================================
  // CORE OPERATIONS
  // ============================================

  /**
   * Encrypt and store a single file. Returns the metadata record
   * which the caller can keep around to drive the UI.
   */
  async storeFile(file: File): Promise<EncryptedFileMeta> {
    const buf = new Uint8Array(await file.arrayBuffer())
    const key = await this.key()
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      buf as BufferSource,
    )

    const id = uniqueId()
    const meta: EncryptedFileMeta = {
      id,
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      iv: bytesToBase64(iv),
      createdAt: Date.now(),
      contentHash: await sha256Hex(buf),
    }

    await distributedStorage.setItem(BLOB_PREFIX + id, bytesToBase64(new Uint8Array(cipher)), {
      replicate: true,
      ttl: TTL_MS,
    })
    await distributedStorage.setItem(META_PREFIX + id, meta, {
      replicate: true,
      ttl: TTL_MS,
    })

    const index = (await distributedStorage.getItem(META_INDEX_KEY)) as string[] | null
    const list = Array.isArray(index) ? [...index, id] : [id]
    await distributedStorage.setItem(META_INDEX_KEY, list, {
      replicate: true,
      ttl: TTL_MS,
    })

    logger.log("INFO", "EncryptedStorage", `Stored ${file.name} (${file.size} bytes)`)
    return meta
  }

  /**
   * Decrypt + return a stored file as a `Blob` so the UI can offer a
   * download link via `URL.createObjectURL`.
   */
  async loadFile(id: string): Promise<DecryptedFile | null> {
    const meta = (await distributedStorage.getItem(META_PREFIX + id)) as EncryptedFileMeta | null
    const cipherB64 = (await distributedStorage.getItem(BLOB_PREFIX + id)) as string | null
    if (!meta || !cipherB64) return null

    const key = await this.key()
    const iv = base64ToBytes(meta.iv)
    const cipher = base64ToBytes(cipherB64)
    let plain: ArrayBuffer
    try {
      plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: iv as BufferSource },
        key,
        cipher as BufferSource,
      )
    } catch (err) {
      logger.log("ERROR", "EncryptedStorage", "Failed to decrypt file", err)
      return null
    }
    return {
      meta,
      blob: new Blob([plain], { type: meta.mimeType }),
    }
  }

  async deleteFile(id: string): Promise<void> {
    await distributedStorage.removeItem(META_PREFIX + id)
    await distributedStorage.removeItem(BLOB_PREFIX + id)
    const index = (await distributedStorage.getItem(META_INDEX_KEY)) as string[] | null
    if (Array.isArray(index)) {
      const next = index.filter((x) => x !== id)
      await distributedStorage.setItem(META_INDEX_KEY, next, {
        replicate: true,
        ttl: TTL_MS,
      })
    }
  }

  async listFiles(): Promise<EncryptedFileMeta[]> {
    const index = (await distributedStorage.getItem(META_INDEX_KEY)) as string[] | null
    if (!Array.isArray(index)) return []
    const metas: EncryptedFileMeta[] = []
    for (const id of index) {
      const m = (await distributedStorage.getItem(META_PREFIX + id)) as EncryptedFileMeta | null
      if (m) metas.push(m)
    }
    return metas.sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Rough sum of all encrypted blob sizes (in bytes). */
  async totalSize(): Promise<number> {
    const metas = await this.listFiles()
    return metas.reduce((sum, m) => sum + m.size, 0)
  }
}

export const encryptedStorage = new EncryptedStorageEngine()
export type { EncryptedStorageEngine }
