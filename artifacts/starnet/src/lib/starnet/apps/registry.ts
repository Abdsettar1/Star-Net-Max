/**
 * Local distributable app registry.
 *
 * Backed by an in-memory map seeded with the built-in apps from
 * `default-apps.ts`. New apps can be registered at runtime via
 * `registerApp(manifest)`, which gates the addition through the value
 * engine (SVP — StarNet Value Protocol) so apps with disallowed content
 * never make it into the catalogue.
 */

import { valueEngine } from "../search"
import type { AppManifest } from "./types"
import { buildDefaultApps } from "./default-apps"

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
   * Register a new app manifest. Throws if the manifest fails the value
   * engine's content check.
   *
   * NOTE: Cryptographic signature verification is still TODO — this
   * method currently trusts the caller. The signature field is preserved
   * on the manifest for the future verification step.
   */
  async registerApp(manifest: AppManifest): Promise<boolean> {
    const contentCheck = await valueEngine.analyzeContent(
      `${manifest.name} ${manifest.description}`,
    )
    if (!contentCheck.isValid) {
      throw new Error("التطبيق ينتهك بروتوكول القيم (SVP)")
    }

    this.apps.set(manifest.id, manifest)
    return true
  }
}

/** Process-wide singleton. */
export const appRegistry = new AppRegistry()
