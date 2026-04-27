# Creator

Sovereign-creator subsystem. The creator is the network's root authority for spiritual and operational integrity. All exports are strictly typed — zero `any`.

## Files
- `creator-permissions.ts` — `ActionContext`, `ActionResult`, permission gates on every privileged action. Returns granular reasons so the UI can explain refusals.
- `creator-intervention.ts` — `InterventionResult`, `InterventionStatistics`. Manual override flows when an automatic gate is insufficient. Records every intervention to the entity store.
- `creator-spiritual-security.ts` — `SerializableState`, `GreetingStatistics`, `SpiritualProtection`, `SpiritualField`, `SpiritualStatus`, `SpiritualBlessing`. Greeting / blessing protocol; pure-data state suitable for serialization.
- `creator-monitor.ts` — `AlertContext`, `MonitoringSummary`. Watches the network for anomalies (anomaly-detection feed) and raises typed alerts.
- `creator-system.ts` — `SilentActionContext`, `CreatorSystemState`. Top-level orchestrator. Wires permissions + intervention + monitor + spiritual security into one cohesive subsystem.

## Public surface
Each file exports its own classes/singletons; there is no barrel — consumers import from the specific module.

## Notes
- All five files passed the T002 zero-`any` audit. Health-indicator narrowing uses `keyof` over the indicator object instead of an `as any` cast.
- Spiritual state is intentionally serialisable so creator continuity survives a tab reload.
