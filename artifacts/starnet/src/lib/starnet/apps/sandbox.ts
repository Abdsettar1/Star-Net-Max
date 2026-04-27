/**
 * Sandboxed execution environment for installed apps.
 *
 * Wraps user-supplied app code in a `new Function(...)` strict-mode
 * closure with a curated context (console, scoped storage, safe crypto
 * helpers, app state). Execution is hard-bounded by `MAX_EXECUTION_TIME`.
 *
 * Resource accounting: every executed action contributes to a
 * per-instance `cpu/memory/network` counter; once `maxCpu` is exceeded,
 * subsequent runs are rejected. A `flowCost` is computed from the
 * elapsed time and reported back so the engine can charge the user.
 *
 * Note: `new Function` does not provide true isolation — a production
 * deployment would swap this for a Web Worker or WebAssembly host. The
 * abstraction is structured so that swap is local to this file.
 */

import { cryptoEngine } from "../core"
import type { AppExecutionResult, AppInstance, InstalledApp, SandboxLimits } from "./types"

const STORAGE_PREFIX = "starnet_app_"

const DEFAULT_LIMITS: SandboxLimits = {
  maxCpu: 0.1, // 10% CPU
  maxMemory: 100, // 100 MB
  maxNetworkQuota: 50, // 50 MB / day
  maxExecutionTime: 30_000, // 30 s
  maxStorageQuota: 50, // 50 MB
}

const FLOW_BASE_COST = 0.1
const FLOW_PER_SECOND = 0.01
const FLOW_PER_KB = 0.001
const MS_PER_SECOND = 1000
const SECONDS_PER_MINUTE = 60
const FLOW_COST_PRECISION = 100

interface ResourceUsage {
  cpu: number
  memory: number
  network: number
}

export class SandboxEnvironment {
  private limits: SandboxLimits = { ...DEFAULT_LIMITS }

  private activeInstances: Map<string, AppInstance> = new Map()
  private resourceUsage: Map<string, ResourceUsage> = new Map()

  async createInstance(
    app: InstalledApp,
    initialState: Record<string, unknown> = {},
  ): Promise<AppInstance> {
    const instanceId = await cryptoEngine.generateIdentityId()

    const instance: AppInstance = {
      id: instanceId,
      appId: app.manifest.id,
      startedAt: Date.now(),
      state: initialState,
      resources: { cpuUsage: 0, memoryUsage: 0, networkUsage: 0 },
    }

    this.activeInstances.set(instanceId, instance)
    this.resourceUsage.set(instanceId, { cpu: 0, memory: 0, network: 0 })

    return instance
  }

  async executeInSandbox(
    instance: AppInstance,
    code: string,
    context: Record<string, unknown>,
  ): Promise<AppExecutionResult> {
    const startTime = Date.now()

    try {
      const usage = this.resourceUsage.get(instance.id)
      if (usage && usage.cpu > this.limits.maxCpu) {
        throw new Error("تم تجاوز حد استخدام المعالج")
      }

      const sandboxContext = this.createRestrictedContext(context, instance)
      const result = await this.executeWithTimeout(
        code,
        sandboxContext,
        this.limits.maxExecutionTime,
      )

      const executionTime = Date.now() - startTime
      this.updateResourceUsage(instance.id, {
        cpu: executionTime / MS_PER_SECOND / SECONDS_PER_MINUTE,
        memory: 0,
        network: 0,
      })

      const flowCost = this.calculateFlowCost(executionTime, 0)

      return { success: true, output: result, flowCost, executionTime }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "خطأ غير معروف",
        flowCost: 0,
        executionTime: Date.now() - startTime,
      }
    }
  }

  private createRestrictedContext(
    context: Record<string, unknown>,
    instance: AppInstance,
  ): Record<string, unknown> {
    return {
      ...context,
      console: {
        log: (...args: unknown[]) => console.log(`[App:${instance.appId}]`, ...args),
        warn: (...args: unknown[]) => console.warn(`[App:${instance.appId}]`, ...args),
        error: (...args: unknown[]) => console.error(`[App:${instance.appId}]`, ...args),
      },
      storage: {
        get: (key: string) => this.getAppStorage(instance.appId, key),
        set: (key: string, value: unknown) =>
          this.setAppStorage(instance.appId, key, value),
        delete: (key: string) => this.deleteAppStorage(instance.appId, key),
      },
      crypto: {
        hash: (data: string) => cryptoEngine.hash(data),
        randomId: () => cryptoEngine.generateIdentityId(),
      },
      state: instance.state,
      setState: (newState: Record<string, unknown>) => {
        instance.state = { ...instance.state, ...newState }
      },
    }
  }

  private async executeWithTimeout(
    code: string,
    context: Record<string, unknown>,
    timeout: number,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("تم تجاوز وقت التنفيذ المسموح"))
      }, timeout)

      try {
        // SECURITY NOTE: `new Function` is *not* a true sandbox. It blocks
        // direct closure access but global identifiers (window, fetch…)
        // remain reachable. A production deployment must swap this for a
        // Web Worker or WebAssembly module — keep the call site here.
        const safeFunction = new Function(
          ...Object.keys(context),
          `"use strict";\n${code}`,
        )

        const result = safeFunction(...Object.values(context))
        clearTimeout(timer)
        resolve(result)
      } catch (error) {
        clearTimeout(timer)
        reject(error)
      }
    })
  }

  private appStorageKey(appId: string, key: string): string {
    return `${STORAGE_PREFIX}${appId}_${key}`
  }

  private getAppStorage(appId: string, key: string): unknown {
    const value = localStorage.getItem(this.appStorageKey(appId, key))
    return value ? JSON.parse(value) : null
  }

  private setAppStorage(appId: string, key: string, value: unknown): void {
    localStorage.setItem(this.appStorageKey(appId, key), JSON.stringify(value))
  }

  private deleteAppStorage(appId: string, key: string): void {
    localStorage.removeItem(this.appStorageKey(appId, key))
  }

  private updateResourceUsage(instanceId: string, delta: ResourceUsage): void {
    const current =
      this.resourceUsage.get(instanceId) || { cpu: 0, memory: 0, network: 0 }
    this.resourceUsage.set(instanceId, {
      cpu: current.cpu + delta.cpu,
      memory: current.memory + delta.memory,
      network: current.network + delta.network,
    })
  }

  private calculateFlowCost(executionTime: number, networkUsage: number): number {
    const timeCost = (executionTime / MS_PER_SECOND) * FLOW_PER_SECOND
    const networkCost = networkUsage * FLOW_PER_KB
    return (
      Math.ceil((FLOW_BASE_COST + timeCost + networkCost) * FLOW_COST_PRECISION) /
      FLOW_COST_PRECISION
    )
  }

  async terminateInstance(instanceId: string): Promise<void> {
    this.activeInstances.delete(instanceId)
    this.resourceUsage.delete(instanceId)
  }

  getActiveInstances(): AppInstance[] {
    return Array.from(this.activeInstances.values())
  }

  getInstanceResources(instanceId: string): AppInstance["resources"] | null {
    return this.activeInstances.get(instanceId)?.resources || null
  }
}

/** Process-wide singleton. */
export const sandbox = new SandboxEnvironment()
