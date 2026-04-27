/**
 * Onion-layer crypto primitives for FlowVPN.
 *
 * Each circuit hop holds an RSA-OAEP keypair plus a per-hop AES-GCM
 * symmetric key. Outgoing payloads are wrapped in three nested layers
 * (one per hop), each layer's symmetric key sealed by the corresponding
 * hop's RSA public key.
 *
 * Wire format of a single layer:
 *
 *   [ uint16 BE wrappedKey length ][ wrappedKey bytes ][ AES-GCM ciphertext ]
 *
 * Pure stateless functions — no engine state, easy to unit-test.
 */

const RSA_MODULUS_BITS = 2048
const RSA_PUBLIC_EXPONENT = new Uint8Array([1, 0, 1])
const AES_KEY_BITS = 256
const AES_GCM_IV_BYTES = 12
/** First N bytes of the SHA-256 digest of the SPKI export → 2N hex chars. */
const FINGERPRINT_BYTES = 8

// ============================================
// LOW-LEVEL HELPERS
// ============================================

/** Hex-encode any `ArrayBuffer`. */
export function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/**
 * Compute a Tor-style fingerprint: SHA-256 of the SPKI export, then
 * the first {@link FINGERPRINT_BYTES} bytes as uppercase hex.
 *
 * NOTE: an earlier implementation simply took the first 8 bytes of the
 * raw SPKI, which is **not** key-specific — those bytes are the
 * DER/ASN.1 SubjectPublicKeyInfo header and identical for every
 * RSA-2048 key. Tests caught that and we now hash properly.
 */
export async function fingerprintFromKey(spki: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", spki)
  const u8 = new Uint8Array(digest).slice(0, FINGERPRINT_BYTES)
  return Array.from(u8)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join("")
}

/**
 * Copy a `Uint8Array` view into a brand-new standalone `ArrayBuffer`.
 * Avoids `SharedArrayBuffer` / resizable-buffer type friction when
 * passing into `subtle.encrypt` / `subtle.decrypt`.
 */
export function toAB(u8: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(u8.byteLength)
  new Uint8Array(out).set(u8)
  return out
}

/** Concatenate any number of byte arrays into a single `Uint8Array`. */
export function concat(...arrs: Uint8Array[]): Uint8Array {
  const total = arrs.reduce((s, a) => s + a.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const a of arrs) {
    out.set(a, offset)
    offset += a.length
  }
  return out
}

// ============================================
// KEY GENERATION
// ============================================

export interface HopKeys {
  publicKey: CryptoKey
  privateKey: CryptoKey
  symmetricKey: CryptoKey
  fingerprint: string
}

/** Generate an RSA-OAEP keypair + AES-GCM session key for a single hop. */
export async function generateHopKeys(): Promise<HopKeys> {
  const rsa = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: RSA_MODULUS_BITS,
      publicExponent: RSA_PUBLIC_EXPONENT,
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  )
  const aes = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: AES_KEY_BITS },
    true,
    ["encrypt", "decrypt"],
  )
  const spki = await crypto.subtle.exportKey("spki", rsa.publicKey)
  return {
    publicKey: rsa.publicKey,
    privateKey: rsa.privateKey,
    symmetricKey: aes,
    fingerprint: await fingerprintFromKey(spki),
  }
}

// ============================================
// AES-GCM ENCRYPT / DECRYPT
// ============================================

/** AES-GCM encrypt with a fresh IV; output = IV ‖ ciphertext. */
export async function aesEncrypt(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES))
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toAB(iv) }, key, toAB(plaintext))
  const out = new Uint8Array(iv.length + ct.byteLength)
  out.set(iv, 0)
  out.set(new Uint8Array(ct), iv.length)
  return out
}

/** Inverse of {@link aesEncrypt}. */
export async function aesDecrypt(key: CryptoKey, payload: Uint8Array): Promise<Uint8Array> {
  const iv = payload.slice(0, AES_GCM_IV_BYTES)
  const ct = payload.slice(AES_GCM_IV_BYTES)
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: toAB(iv) }, key, toAB(ct))
  return new Uint8Array(pt)
}

// ============================================
// RSA-OAEP WRAP / UNWRAP OF AES KEY
// ============================================

/** Export an AES-GCM key as raw bytes, then RSA-OAEP-encrypt under `rsaPub`. */
export async function rsaWrapAesKey(rsaPub: CryptoKey, aes: CryptoKey): Promise<Uint8Array> {
  const raw = await crypto.subtle.exportKey("raw", aes)
  const wrapped = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, rsaPub, raw)
  return new Uint8Array(wrapped)
}

/** Inverse of {@link rsaWrapAesKey}. */
export async function rsaUnwrapAesKey(rsaPriv: CryptoKey, wrapped: Uint8Array): Promise<CryptoKey> {
  const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, rsaPriv, toAB(wrapped))
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"])
}

// ============================================
// LAYER PACK / UNPACK
// ============================================

/** Prepend a uint16-BE length-prefixed `wrappedKey` to its `ciphertext`. */
export function packLayer(wrappedKey: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  const header = new Uint8Array(2)
  new DataView(header.buffer).setUint16(0, wrappedKey.length, false)
  return concat(header, wrappedKey, ciphertext)
}

/** Inverse of {@link packLayer}. */
export function unpackLayer(packed: Uint8Array): {
  wrappedKey: Uint8Array
  ciphertext: Uint8Array
} {
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
  const len = view.getUint16(0, false)
  return {
    wrappedKey: packed.slice(2, 2 + len),
    ciphertext: packed.slice(2 + len),
  }
}
