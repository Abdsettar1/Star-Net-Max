/**
 * Message-level cryptography helpers.
 *
 * Wraps the global `cryptoEngine` to provide message-specific operations:
 * - `encryptMessage` — generates an ephemeral AES-GCM key + IV per message
 * - `signMessage` — signs message contents with a sender private key
 * - `generateMessageId` — creates a unique opaque message identifier
 */

import { cryptoEngine } from "../core"

export class MessageCrypto {
  /** Encrypt a plaintext message body with a fresh AES-GCM key + IV. */
  async encryptMessage(
    content: string,
    _recipientPublicKey: string,
  ): Promise<{
    encryptedContent: string
    iv: string
  }> {
    const crypto = window.crypto
    const aesKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"],
    )

    const iv = crypto.getRandomValues(new Uint8Array(12))
    const encoder = new TextEncoder()
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      aesKey,
      encoder.encode(content),
    )

    return {
      encryptedContent: cryptoEngine.arrayBufferToBase64(encrypted),
      iv: cryptoEngine.arrayBufferToBase64(iv.buffer as ArrayBuffer),
    }
  }

  /** Sign a message body with a sender private key. */
  async signMessage(content: string, privateKey: CryptoKey): Promise<string> {
    const signature = await cryptoEngine.sign(content, privateKey)
    return cryptoEngine.arrayBufferToBase64(signature)
  }

  /** Generate a unique message identifier. */
  async generateMessageId(): Promise<string> {
    return cryptoEngine.generateIdentityId()
  }
}

/** Process-wide singleton used by `MessagingEngine` and any external callers. */
export const messageCrypto = new MessageCrypto()
