/**
 * Pure type contracts for the App Engine layer.
 */

export type AppPermission =
  | "storage"
  | "network"
  | "crypto"
  | "identity"
  | "flow"
  | "ui"
  | "notifications"
  | "camera"
  | "microphone"
  | "location"

export type AppStatus =
  | "available"
  | "installed"
  | "running"
  | "suspended"
  | "error"

export interface AppManifest {
  id: string
  name: string
  version: string
  description: string
  author: {
    id: string
    name: string
    publicKey: string
  }
  permissions: AppPermission[]
  category: string
  tags: string[]
  icon?: string
  homepage?: string
  repository?: string
  signature: string
  createdAt: number
  updatedAt: number
}

export interface InstalledApp {
  manifest: AppManifest
  status: AppStatus
  installedAt: number
  lastUsed: number
  flowSpent: number
  dataUsage: number
  permissions: {
    granted: AppPermission[]
    denied: AppPermission[]
  }
}

export interface AppInstance {
  id: string
  appId: string
  startedAt: number
  state: Record<string, unknown>
  resources: {
    cpuUsage: number
    memoryUsage: number
    networkUsage: number
  }
}

export interface AppExecutionResult {
  success: boolean
  output?: unknown
  error?: string
  flowCost: number
  executionTime: number
}

export interface SandboxLimits {
  /** CPU budget as a fraction in [0..1]. */
  maxCpu: number
  /** Memory budget in MB. */
  maxMemory: number
  /** Network budget in MB / day. */
  maxNetworkQuota: number
  /** Hard execution timeout in ms. */
  maxExecutionTime: number
  /** Storage budget in MB. */
  maxStorageQuota: number
}
