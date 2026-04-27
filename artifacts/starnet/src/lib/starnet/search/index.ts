/**
 * StarNet Search (legacy) — public barrel.
 *
 * The legacy search layer is split into focused modules; this file is
 * the stable import surface used by `components/starnet/search-panel.tsx`
 * and `lib/starnet/apps/registry.ts`:
 *
 * - `types.ts`            — Intent / SearchResult / SVP / Web2 contracts
 * - `intent-analyzer.ts`  — `IntentAnalyzer` + `intentAnalyzer` singleton
 * - `value-engine.ts`     — `ValueEngine` + `valueEngine` singleton (SVP)
 * - `web2-bridge.ts`      — `Web2Bridge` + `web2Bridge` singleton
 * - `local-apps.ts`       — built-in Arabic app seed data
 * - `engine.ts`           — `SmartSearch` + `smartSearch` + `search` facade
 *
 * NOTE: a more recent search engine lives at `search/smart-search.ts`
 * with its own `SearchQuery` / `SearchResult` shape. Both stacks ship
 * side-by-side; the public `lib/starnet/index.ts` barrel re-exports the
 * modern one while this barrel preserves the legacy surface.
 */

export type {
  IntentType,
  Intent,
  ExtractedEntities,
  IntentPattern,
  SearchResult,
  SearchOptions,
  SearchResponse,
  ViolationSeverity,
  ContentViolation,
  ContentAnalysisResult,
  SiteAnalysis,
  Web2VisitResult,
} from "./types"

export { IntentAnalyzer, intentAnalyzer } from "./intent-analyzer"

export { ValueEngine, valueEngine } from "./value-engine"

export { Web2Bridge, web2Bridge } from "./web2-bridge"

export { SmartSearch, smartSearch, search } from "./engine"
