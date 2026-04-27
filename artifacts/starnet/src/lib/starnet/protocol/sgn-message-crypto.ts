/**
 * Pure crypto helpers for the SGN protocol.
 *
 * These were originally private methods of `SGNProtocolEngine` but are
 * really stateless functions parameterised by a `CryptoKey` — extracting
 * them keeps the engine class focused on connection state.
 *
 * SECURITY NOTE: `deriveSharedKey` currently derives the AES-GCM key by
 * SHA-256 hashing the concatenation of the two peer ids. That is **not**
 * a true Diffie–Hellman exchange — both endpoints can compute the same
 * key from public data, so it provides no confidentiality against any
 * third party that knows the peer ids. A real implementation must
 * exchange ECDH public keys via the signaling channel and call
 * `subtle.deriveKey({ name: 'ECDH', public }, ...)`. Tracked as a TODO.
 */

const NONCE_BYTES = 12
const AES_KEY_BITS = 256

/** Hex-encode a `Uint8Array`. */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** Generate a fresh `NONCE_BYTES`-byte random nonce as hex. */
export function generateNonceHex(): { bytes: Uint8Array; hex: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  return { bytes, hex: bytesToHex(bytes) }
}

/**
 * Derive a per-pair AES-GCM key. See SECURITY NOTE at top of file —
 * this is a placeholder, not a real ECDH agreement.
 */
export async function deriveSharedKey(
  localPeerId: string,
  remotePeerId: string,
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(remotePeerId + localPeerId),
  )

  return crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "AES-GCM", length: AES_KEY_BITS },
    false,
    ["encrypt", "decrypt"],
  )
}

/**
 * AES-256-GCM encrypt a JSON-serialisable payload with a fresh 12-byte
 * IV. Returns base64(iv ‖ ciphertext). When `key` is null/undefined the
 * payload is returned as plain JSON (caller controls whether the
 * recipient is supposed to expect ciphertext).
 */
export async function encryptPayload(
  payload: unknown,
  key: CryptoKey | null | undefined,
): Promise<string> {
  if (!key) return JSON.stringify(payload)

  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  const data = new TextEncoder().encode(JSON.stringify(payload))

  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data)

  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv, 0)
  combined.set(new Uint8Array(encrypted), iv.length)

  return btoa(String.fromCharCode(...combined))
}

/** AES-256-GCM decrypt a base64(iv ‖ ciphertext) blob and JSON-parse. */
export async function decryptPayload(
  encryptedData: string,
  key: CryptoKey,
): Promise<unknown> {
  const combined = Uint8Array.from(atob(encryptedData), (c) => c.charCodeAt(0))
  const iv = combined.slice(0, NONCE_BYTES)
  const ciphertext = combined.slice(NONCE_BYTES)

  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext)

  return JSON.parse(new TextDecoder().decode(decrypted))
}

/**
 * ECDSA-sign a UTF-8 string with the given private key and hex-encode
 * the signature. The caller is responsible for serialising the message
 * deterministically before signing.
 */
export async function signString(
  message: string,
  signingKey: CryptoKey,
): Promise<string> {
  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    new TextEncoder().encode(message),
  )
  return bytesToHex(new Uint8Array(signatureBuffer))
}
