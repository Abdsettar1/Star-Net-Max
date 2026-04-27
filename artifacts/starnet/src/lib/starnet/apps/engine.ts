/**
 * AppEngine — owns the user's installed-apps catalogue.
 *
 * Responsibilities:
 *   - install / uninstall apps from the local registry or distributed DAG
 *   - charge `INSTALL_COST` Flow on install (regression-tested)
 *   - launch / stop sandboxed instances
 *   - suspend / reactivate apps
 *   - update granted permissions
 *   - persist write-through to both `localStorage` (synchronous fast boot)
 *     and `distributedStorage` (replicated across the user's devices)
 *
 * Boot sequence: the constructor first reads `localStorage` synchronously
 * so the UI can render immediately, then `hydrate()` promotes the list
 * to the distributed layer in the background.
 */

import { flowEconomy, logger } from "../core"
import { distributedStorage } from "../storage/distributed-storage"
import { distributedDAG } from "../storage/distributed-dag"
import type {
  AppExecutionResult,
  AppInstance,
  AppManifest,
  AppPermission,
  InstalledApp,
} from "./types"
import { appRegistry } from "./registry"
import { sandbox } from "./sandbox"

export const STORAGE_KEY = "starnet_installed_apps"
export const INSTALL_COST = 5 // Flow charged on install

const APP_STORAGE_PREFIX = "starnet_app_"
const REQUIRED_PERMISSIONS: AppPermission[] = ["storage", "crypto"]

export class AppEngine {
  private installedApps: Map<string, InstalledApp> = new Map()
  private runningInstances: Map<string, AppInstance> = new Map()
  private hydrated = false

  constructor() {
    this.bootstrapFromLocalStorage()
    void this.hydrate()
  }

  private bootstrapFromLocalStorage(): void {
    if (typeof window === "undefined") return
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY)
      if (!stored) return
      const apps = JSON.parse(stored) as InstalledApp[]
      for (const app of apps) {
        this.installedApps.set(app.manifest.id, app)
      }
    } catch (error) {
      logger.log(
        "WARN",
        "AppEngine",
        "Failed to bootstrap installed apps from localStorage",
        undefined,
        error,
      )
    }
  }

  private async hydrate(): Promise<void> {
    try {
      const stored = await distributedStorage.getItem(STORAGE_KEY)
      if (Array.isArray(stored)) {
        const apps = stored as InstalledApp[]
        this.installedApps.clear()
        for (const app of apps) {
          this.installedApps.set(app.manifest.id, app)
        }
      }
    } catch (error) {
      logger.log(
        "WARN",
        "AppEngine",
        "Distributed hydrate of installed apps failed",
        undefined,
        error,
      )
    } finally {
      this.hydrated = true
    }
  }

  private async persist(): Promise<void> {
    const apps = Array.from(this.installedApps.values())
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(apps))
      } catch (error) {
        logger.log(
          "WARN",
          "AppEngine",
          "Failed to write installed apps to localStorage",
          undefined,
          error,
        )
      }
    }
    try {
      await distributedStorage.setItem(STORAGE_KEY, apps, { replicate: true })
    } catch (error) {
      logger.log(
        "WARN",
        "AppEngine",
        "Failed to write installed apps to distributed storage",
        undefined,
        error,
      )
    }
  }

  /**
   * Install an app from the local registry. Charges `INSTALL_COST` Flow.
   */
  async installApp(
    appId: string,
    grantedPermissions: AppPermission[],
    identityId: string,
  ): Promise<InstalledApp> {
    const manifest = appRegistry.getApp(appId)
    if (!manifest) {
      throw new Error(`التطبيق ${appId} غير موجود في السجل`)
    }
    return this.installManifest(manifest, grantedPermissions, identityId)
  }

  /**
   * Install an app from the distributed DAG. The manifest is fetched by
   * its content hash, validated, registered locally, then installed.
   */
  async installFromDag(
    appHash: string,
    grantedPermissions: AppPermission[],
    identityId: string,
  ): Promise<InstalledApp> {
    const node = await distributedDAG.get(appHash)
    if (!node) {
      throw new Error("التطبيق غير موجود على الشبكة")
    }

    const data = (node as { data?: unknown }).data
    const manifest = data as AppManifest | undefined
    if (!manifest || !manifest.id || !manifest.name || !manifest.author) {
      throw new Error("بيانات التطبيق غير صالحة")
    }

    await appRegistry.registerApp(manifest)
    return this.installManifest(manifest, grantedPermissions, identityId)
  }

  private async installManifest(
    manifest: AppManifest,
    grantedPermissions: AppPermission[],
    identityId: string,
  ): Promise<InstalledApp> {
    if (this.installedApps.has(manifest.id)) {
      throw new Error("التطبيق مثبت مسبقاً")
    }

    for (const required of REQUIRED_PERMISSIONS) {
      if (
        manifest.permissions.includes(required) &&
        !grantedPermissions.includes(required)
      ) {
        throw new Error(`صلاحية ${required} مطلوبة لتثبيت هذا التطبيق`)
      }
    }

    const balance = flowEconomy.getBalance(identityId)
    if (balance < INSTALL_COST) {
      throw new Error(`رصيد غير كافٍ. المطلوب: ${INSTALL_COST} تدفق`)
    }

    // Pass the explicit amount so we charge INSTALL_COST, not the
    // default `premium_features` price.
    await flowEconomy.consume(identityId, INSTALL_COST, "premium_features")

    const deniedPermissions = manifest.permissions.filter(
      (p) => !grantedPermissions.includes(p),
    )

    const installedApp: InstalledApp = {
      manifest,
      status: "installed",
      installedAt: Date.now(),
      lastUsed: Date.now(),
      flowSpent: INSTALL_COST,
      dataUsage: 0,
      permissions: { granted: grantedPermissions, denied: deniedPermissions },
    }

    this.installedApps.set(manifest.id, installedApp)
    await this.persist()

    logger.log(
      "INFO",
      "AppEngine",
      `Installed app ${manifest.id} (${manifest.name})`,
    )
    return installedApp
  }

  async uninstallApp(appId: string): Promise<void> {
    if (this.runningInstances.has(appId)) {
      await this.stopApp(appId)
    }

    if (typeof window !== "undefined") {
      const prefix = `${APP_STORAGE_PREFIX}${appId}_`
      const keys: string[] = []
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i)
        if (k && k.startsWith(prefix)) keys.push(k)
      }
      for (const key of keys) window.localStorage.removeItem(key)
    }

    this.installedApps.delete(appId)
    await this.persist()
    logger.log("INFO", "AppEngine", `Uninstalled app ${appId}`)
  }

  async launchApp(appId: string): Promise<AppInstance> {
    const installedApp = this.installedApps.get(appId)
    if (!installedApp) {
      throw new Error("التطبيق غير مثبت")
    }
    if (installedApp.status === "suspended") {
      throw new Error("التطبيق معلق - أعد تفعيله قبل التشغيل")
    }

    const existing = this.runningInstances.get(appId)
    if (existing) return existing

    const instance = await sandbox.createInstance(installedApp)

    installedApp.status = "running"
    installedApp.lastUsed = Date.now()

    this.runningInstances.set(appId, instance)
    await this.persist()

    return instance
  }

  async stopApp(appId: string): Promise<void> {
    const instance = this.runningInstances.get(appId)
    if (instance) {
      await sandbox.terminateInstance(instance.id)
      this.runningInstances.delete(appId)
    }

    const installedApp = this.installedApps.get(appId)
    if (installedApp && installedApp.status === "running") {
      installedApp.status = "installed"
      await this.persist()
    }
  }

  async executeAppAction(
    appId: string,
    action: string,
    params: Record<string, unknown>,
  ): Promise<AppExecutionResult> {
    const instance = this.runningInstances.get(appId)
    if (!instance) {
      throw new Error("التطبيق غير قيد التشغيل")
    }

    const installedApp = this.installedApps.get(appId)
    if (!installedApp) {
      throw new Error("التطبيق غير مثبت")
    }

    const code = `
      return { action: ${JSON.stringify(action)}, params: ${JSON.stringify(params)}, executed: true };
    `

    const result = await sandbox.executeInSandbox(instance, code, params)

    if (result.success && result.flowCost > 0) {
      installedApp.flowSpent += result.flowCost
      await this.persist()
    }

    return result
  }

  /**
   * Suspend an installed app. Stops it if running and blocks future
   * launches until `reactivateApp` is called.
   */
  async suspendApp(appId: string, reason: string): Promise<boolean> {
    const installedApp = this.installedApps.get(appId)
    if (!installedApp) return false

    await this.stopApp(appId)
    installedApp.status = "suspended"
    await this.persist()
    logger.log("INFO", "AppEngine", `Suspended app ${appId} (${reason})`)
    return true
  }

  async reactivateApp(appId: string): Promise<boolean> {
    const installedApp = this.installedApps.get(appId)
    if (!installedApp || installedApp.status !== "suspended") return false
    installedApp.status = "installed"
    await this.persist()
    logger.log("INFO", "AppEngine", `Reactivated app ${appId}`)
    return true
  }

  /**
   * Replace the granted-permissions list for an installed app.
   * Returns the updated record, or `null` if the app is not installed.
   */
  async updatePermissions(
    appId: string,
    grantedPermissions: AppPermission[],
  ): Promise<InstalledApp | null> {
    const installedApp = this.installedApps.get(appId)
    if (!installedApp) return null
    const denied = installedApp.manifest.permissions.filter(
      (p) => !grantedPermissions.includes(p),
    )
    installedApp.permissions = { granted: grantedPermissions, denied }
    await this.persist()
    return installedApp
  }

  getInstalledApps(): InstalledApp[] {
    return Array.from(this.installedApps.values())
  }

  getInstalledApp(appId: string): InstalledApp | null {
    return this.installedApps.get(appId) || null
  }

  isInstalled(appId: string): boolean {
    return this.installedApps.has(appId)
  }

  isRunning(appId: string): boolean {
    return this.runningInstances.has(appId)
  }

  getRunningApps(): AppInstance[] {
    return Array.from(this.runningInstances.values())
  }

  isHydrated(): boolean {
    return this.hydrated
  }
}

/** Process-wide singleton. */
export const appEngine = new AppEngine()
