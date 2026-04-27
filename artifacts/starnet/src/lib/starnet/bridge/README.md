# Bridge

Web2 ↔ StarNet interop. Lets users land on a legacy URL and discover a StarNet-native alternative.

## Files
- `web2-bridge.tsx` — `web2Bridge` singleton. Public API:
  - `analyzeSite(url)` → `SiteAnalysis` (category, safety verdict, value-engine warnings).
  - `findAlternatives(keyword)` → `AlternativeApp[]` (matching native StarNet apps).
  - `isSafe(url)` — quick boolean check.

  Also exports the small React UI banner shown when a Web2 result is surfaced (`BridgeBanner`-style component).

## Public surface
Re-exported via `@/lib/starnet`.

## Integration
- `smart-search.ts.searchWeb2Gateway` calls `analyzeSite` for pasted URLs and `findAlternatives` for keyword discovery. Every Web2 result it returns carries explicit `warnings`.
- The browser chrome surfaces the bridge banner when the user navigates to `https://...` rather than `sgn://...`.

## Notes
This is the **only** code path that reaches the public Web. All Web2 access is logged + value-screened.
