/**
 * Pure crypto helpers for the SGN protocol.
 *
 * These were originally private methods of `SGNProtocolEngine` but are
 * really stateless functions parameterised by a `CryptoKey` — extracting
 * them keeps the engine class focused on connection state.
 *
 * SECURITY MODEL — UPDATED:
 * -------------------------
 *
 *  The protocol now performs a *real* ECDH(P-256) key agreement between
 *  the two peers as soon as the WebRTC data channel is open. The result
 *  is fed into HKDF-SHA-256 to derive the AES-256-GCM session key
 *  (`deriveSharedKeyEcdh`).
 *
 *  Until that handshake completes (a tiny window between data-channel
 *  open and the first key-exchange message), peers fall back to the
 *  *provisional* key returned by {@link deriveProvisionalKey}, which is
 *  deterministic from the two peer ids. Provisional keys are explicitly
 *  not confidential against third parties — they exist only so that the
 *  protocol can always send/receive *something* during that window
 *  without crashing. Senders must mark such packets with `encrypted: false`
 *  on the wire, and the engine refuses to send sensitive payloads
 *  (anything other than the key-exchange itself) before the upgrade.
 */

const NONCE_BYTES = 12
const AES_KEY_BITS = 256

/** Hex-encode a `Uint8Array`. */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** Hex-decode a hex string into a `Uint8Array`. Throws on odd length. */
export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error("hex string must have even length")
  }
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

/**
 * Internal helper — guarantee a fresh `Uint8Array` backed by a plain
 * `ArrayBuffer` (not `SharedArrayBuffer`), so it is assignable to the
 * `BufferSource` shape that `crypto.subtle.*` expects under TS 5.7.
 *
 * The explicit `Uint8Array<ArrayBuffer>` return type is critical — the
 * default `Uint8Array` is generic over `ArrayBufferLike`, which the new
 * lib.dom.d.ts no longer accepts here.
 */
function toArrayBufferBytes(src: Uint8Array): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(src.byteLength)
  const copy = new Uint8Array(buf)
  copy.set(src)
  return copy
}

/** Generate a fresh `NONCE_BYTES`-byte random nonce as hex. */
export function generateNonceHex(): { bytes: Uint8Array; hex: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  return { bytes, hex: bytesToHex(bytes) }
}

// ============================================
// ECDH (P-256) — real key agreement
// ============================================

const ECDH_CURVE = "P-256"

/** Generate a fresh ECDH P-256 key pair (extractable so we can export the public half). */
export async function generateEcdhKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"],
  )
}

/** Export an ECDH public key as raw bytes (hex-encoded for transport). */
export async function exportEcdhPublicKey(publicKey: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", publicKey)
  return bytesToHex(new Uint8Array(raw))
}

/** Import a peer's ECDH public key from raw hex bytes. */
export async function importEcdhPublicKey(hex: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    toArrayBufferBytes(hexToBytes(hex)),
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    [],
  )
}

/**
 * Real ECDH key agreement: derive a 256-bit AES-GCM session key from
 * `myPrivateKey` and the peer's `theirPublicKey`. Both peers compute
 * the same key without ever exchanging it on the wire.
 *
 * The raw ECDH shared secret is fed through HKDF-SHA-256 with the
 * fixed info string `"StarNet/SGN/v1"` and an empty salt to bind the
 * key to this protocol.
 */
export async function deriveSharedKeyEcdh(
  myPrivateKey: CryptoKey,
  theirPublicKey: CryptoKey,
): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: theirPublicKey },
    myPrivateKey,
    256,
  )

  const hkdfBase = await crypto.subtle.importKey(
    "raw",
    sharedBits,
    "HKDF",
    false,
    ["deriveKey"],
  )

  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(new ArrayBuffer(0)),
      info: toArrayBufferBytes(new TextEncoder().encode("StarNet/SGN/v1")),
    },
    hkdfBase,
    { name: "AES-GCM", length: AES_KEY_BITS },
    false,
    ["encrypt", "decrypt"],
  )
}

/**
 * Provisional, *non-confidential* AES-GCM key derived deterministically
 * from the two peer ids. Used only during the handshake window — see
 * the SECURITY MODEL note at the top of this file.
 *
 * The two ids are lexicographically sorted before hashing, so the
 * function is symmetric in its arguments — both peers agree on the
 * same key regardless of which one calls `deriveProvisionalKey(self,
 * other)` first. This fixes a subtle bug in the previous helper which
 * was advertised as "shared" but actually returned different keys on
 * each side, breaking the bootstrap window completely.
 */
export async function deriveProvisionalKey(
  localPeerId: string,
  remotePeerId: string,
): Promise<CryptoKey> {
  const [a, b] = [localPeerId, remotePeerId].sort()
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    toArrayBufferBytes(new TextEncoder().encode(`${a}\u0001${b}`)),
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
 * @deprecated use {@link deriveSharedKeyEcdh} after a real key exchange,
 * or {@link deriveProvisionalKey} explicitly for the bootstrap window.
 * Preserved for backwards compatibility with the previous protocol.
 */
export const deriveSharedKey = deriveProvisionalKey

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
  const data = toArrayBufferBytes(new TextEncoder().encode(JSON.stringify(payload)))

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
  const iv = toArrayBufferBytes(combined.slice(0, NONCE_BYTES))
  const ciphertext = toArrayBufferBytes(combined.slice(NONCE_BYTES))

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

/**
 * Verify a hex-encoded ECDSA signature against the given message using
 * the supplied verifier public key. Returns `false` on any failure
 * (invalid hex, wrong length, signature mismatch, key import error).
 */
export async function verifySignature(
  message: string,
  signatureHex: string,
  publicKey: CryptoKey,
): Promise<boolean> {
  try {
    const sig = toArrayBufferBytes(hexToBytes(signatureHex))
    const msg = toArrayBufferBytes(new TextEncoder().encode(message))
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      sig,
      msg,
    )
  } catch {
    return false
  }
}

/**
 * Import an ECDSA P-256 public key from SubjectPublicKeyInfo (SPKI)
 * bytes. Accepts both raw bytes and hex strings.
 */
export async function importEcdsaPublicKey(
  spki: string | Uint8Array,
): Promise<CryptoKey> {
  const bytes = toArrayBufferBytes(
    typeof spki === "string" ? hexToBytes(spki) : spki,
  )
  return crypto.subtle.importKey(
    "spki",
    bytes,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  )
}
