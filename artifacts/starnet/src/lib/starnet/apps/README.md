# Apps

Native StarNet app runtime: catalogue, install, sandbox, execute.

## Files
- `types.ts` — `AppManifest`, `InstalledApp`, `AppInstance`, `AppExecutionResult`, `AppPermission`, `AppStatus`.
- `default-apps.ts` — built-in Arabic app seed catalogue (greeting, calculator, prayer-times, ...).
- `registry.ts` — `appRegistry` singleton. Browse + search the catalogue (Web2 alternatives surface here too).
- `engine.ts` — `appEngine` singleton. `install(manifest)`, `uninstall(appId)`, `launch(appId)`, `getInstalled()`. Settles an `app_install` Flow transaction on install.
- `sandbox.ts` — `sandbox` singleton. Wraps app execution in an iframe with strict CSP + `sandbox` flags; brokers postMessage RPCs.
- `index.ts` — barrel re-export.

## Public surface
Re-exported via `@/lib/starnet`.

## Tests
`app-engine.test.ts`.

## Integration
- `components/starnet/app-store.tsx` (lazy-loaded by `pages/Home.tsx`) consumes `appRegistry` + `appEngine`.
- `core/flow-economy.ts` accepts `app_install` as a transaction kind.
