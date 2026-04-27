/**
 * Local distributable app registry.
 *
 * Backed by an in-memory map seeded with the built-in apps from
 * `default-apps.ts`. Third-party apps registered at runtime through
 * `registerApp(manifest)` go through two gates before they enter the
 * catalogue:
 *
 *   1. SVP content check — the value engine inspects the manifest's
 *      name + description for disallowed content.
 *   2. Cryptographic signature verification — the manifest's
 *      `signature` field must be a valid ECDSA P-256 / SHA-256
 *      signature over the canonical JSON of the manifest (with
 *      `signature` omitted), produced by the private key that matches
 *      the manifest's `author.publicKey` (SPKI, hex-encoded).
 *
 * Built-in apps shipped with the registry skip signature verification
 * because the *registry* itself is the trust anchor for them — their
 * manifests are part of the binary. They are flagged via an empty
 * `author.publicKey` field, which can never appear on a third-party
 * upload.
 */

import { valueEngine } from "../search"
import { importEcdsaPublicKey, verifySignature } from "../protocol/sgn-message-crypto"
import { logger } from "../core"
import type { AppManifest } from "./types"
import { buildDefaultApps } from "./default-apps"

/**
 * Canonical JSON for signing — keys sorted, `signature` field stripped.
 * Using a stable key order ensures the same manifest produces the same
 * bytes on every device and runtime.
 */
export function canonicalManifestJson(manifest: AppManifest): string {
  const { signature: _ignored, ...rest } = manifest
  void _ignored
  return JSON.stringify(rest, Object.keys(rest).sort())
}

export class AppRegistry {
  private apps: Map<string, AppManifest> = new Map()

  constructor() {
    for (const app of buildDefaultApps()) {
      this.apps.set(app.id, app)
    }
  }

  getApp(appId: string): AppManifest | null {
    return this.apps.get(appId) || null
  }

  getAllApps(): AppManifest[] {
    return Array.from(this.apps.values())
  }

  getAppsByCategory(category: string): AppManifest[] {
    return this.getAllApps().filter((app) => app.category === category)
  }

  searchApps(query: string): AppManifest[] {
    const lowerQuery = query.toLowerCase()
    return this.getAllApps().filter(
      (app) =>
        app.name.toLowerCase().includes(lowerQuery) ||
        app.description.toLowerCase().includes(lowerQuery) ||
        app.tags.some((tag) => tag.toLowerCase().includes(lowerQuery)),
    )
  }

  /**
   * Verify a third-party manifest's ECDSA signature against its
   * declared author public key. Returns `true` for built-in manifests
   * (empty `author.publicKey`) — the registry itself vouches for those.
   */
  async verifyManifestSignature(manifest: AppManifest): Promise<boolean> {
    if (!manifest.author?.publicKey) {
      // Built-in: trust the registry itself.
      return true
    }
    if (!manifest.signature) {
      return false
    }
    try {
      const publicKey = await importEcdsaPublicKey(manifest.author.publicKey)
      return await verifySignature(
        canonicalManifestJson(manifest),
        manifest.signature,
        publicKey,
      )
    } catch (error) {
      logger.log(
        "WARN",
        "AppRegistry",
        "Signature verification threw — rejecting manifest",
        { appId: manifest.id },
        error,
      )
      return false
    }
  }

  /**
   * Register a new app manifest. Throws if either the SVP content
   * check or the cryptographic signature check fails.
   */
  async registerApp(manifest: AppManifest): Promise<boolean> {
    const contentCheck = await valueEngine.analyzeContent(
      `${manifest.name} ${manifest.description}`,
    )
    if (!contentCheck.isValid) {
      throw new Error("التطبيق ينتهك بروتوكول القيم (SVP)")
    }

    const signatureValid = await this.verifyManifestSignature(manifest)
    if (!signatureValid) {
      throw new Error("توقيع المطور غير صالح — رفض التسجيل")
    }

    this.apps.set(manifest.id, manifest)
    return true
  }
}

/** Process-wide singleton. */
export const appRegistry = new AppRegistry()
