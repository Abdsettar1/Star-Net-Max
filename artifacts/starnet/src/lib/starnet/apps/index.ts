/**
 * StarNet Apps — public barrel.
 *
 * The apps layer is split into focused modules; this file is the stable
 * import surface used by the UI and tests via `@/lib/starnet/apps`:
 *
 * - `types.ts`         — pure type contracts (AppManifest, InstalledApp, …)
 * - `default-apps.ts`  — built-in Arabic apps factory
 * - `sandbox.ts`       — `SandboxEnvironment` class + `sandbox` singleton
 * - `registry.ts`      — `AppRegistry` class + `appRegistry` singleton
 * - `engine.ts`        — `AppEngine` class + `appEngine` singleton +
 *                        `STORAGE_KEY` / `INSTALL_COST`
 *
 * Re-exports below cover every name the previous monolithic file exposed
 * so existing consumers (and the test suite) keep working unchanged.
 */

export type {
  AppPermission,
  AppStatus,
  AppManifest,
  InstalledApp,
  AppInstance,
  AppExecutionResult,
  SandboxLimits,
} from "./types"

export { SandboxEnvironment, sandbox } from "./sandbox"

export { AppRegistry, appRegistry } from "./registry"

export { AppEngine, appEngine, STORAGE_KEY, INSTALL_COST } from "./engine"
