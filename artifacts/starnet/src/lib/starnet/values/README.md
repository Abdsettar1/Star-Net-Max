# Values

Spiritual Value Protocol (SVP) — content quality + safety filtering.

## Files
- `value-engine.ts` — `valueEngine` singleton. Public API: `analyze(content)`, `filterResults(results, userValues)`, `categoryFor(text)`. Returns `ContentAnalysis` with `ViolationDetail[]` (type, severity, evidence). Categories: `religious`, `educational`, `family`, `entertainment`, `news`, ...

## Public surface
Re-exported via `@/lib/starnet`. Also re-exported (legacy interface) via `@/lib/starnet/search`.

## Integration
- `smart-search.ts` calls `valueEngine.filterResults` after fetching network + Web2 results.
- `bridge/web2-bridge.tsx` consults `valueEngine.analyze` before returning a Web2 alternative.

## Notes
This module owns the only value taxonomy in the codebase. Do not duplicate categories elsewhere — extend this module instead.
