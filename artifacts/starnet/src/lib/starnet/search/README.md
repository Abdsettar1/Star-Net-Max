# Search

Two side-by-side stacks share this directory.

## Modern stack — `smart-search.ts` (preferred)
- `smart-search.ts` — `smartSearch` singleton. Public API: `search(raw, options)`. Composes intent → local index → P2P fan-out → optional Web2 gateway → value-engine filter → ranking.
- `smart-search-types.ts` — `SearchQuery`, `SearchResult`, `SearchResponse`, `SearchOptions`, `SearchIntent`. Re-exported via the project barrel `@/lib/starnet`.
- `smart-search-builtin.ts` — built-in StarNet apps that always rank locally.
- `smart-search-patterns.ts` — intent / category regex tables.
- `p2p-search-transport.ts` — typed wire over the SGN `"search"` channel. Fans queries to every search-capable peer with `Promise.allSettled`, single-resolve correlator per requestId. Replies are normalised to `source:"network"` by the responder.
- `web2-bridge.ts` — internal helper used by Web2 fallback.

## Legacy stack
- `engine.ts` — original `SmartSearch` + `search` facade.
- `intent-analyzer.ts` — `IntentAnalyzer` singleton.
- `value-engine.ts` — local SVP filter.
- `local-apps.ts` — Arabic seed catalogue.
- `types.ts` — legacy contracts. **Distinct from `smart-search-types.ts`** — never mix them.
- Re-exported via `@/lib/starnet/search`.

## Integration
- The project barrel `@/lib/starnet` re-exports the **modern** types.
- `components/starnet/search-panel.tsx` consumes the **legacy** facade.
- `components/starnet/browser-content.tsx` consumes the **modern** `smartSearch`.

## Tests
`intent-analyzer.test.ts`, `value-engine.test.ts`, `p2p-search-transport.test.ts`.
