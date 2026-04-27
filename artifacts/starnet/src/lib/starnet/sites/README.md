# Sites

Native StarNet sites — content packaged as a sandboxed iframe document, addressed by `sgn://` URI.

## Files
- `types.ts` — `Site`, `SiteManifest`, `SiteRecord`, `SiteResolution`, `SitePermission`.
- `site-registry.ts` — registry of installed sites. Adds, removes, lists, looks up by URI.
- `site-resolver.ts` — resolves an `sgn://...` URI to a hydrated site (registry → storage → sandbox doc).
- `site-storage.ts` — persistence (in-memory + localStorage mirror) for site bytes & manifest.
- `zip-handler.ts` — `extractZip(blob)` parses a `.zip` upload; `buildSandboxDocument(files)` assembles the iframe HTML/CSS/JS document with sandboxing & CSP applied.

## Public surface
Re-exported via `@/lib/starnet/sites`.

## Integration
- `components/starnet/site-sandbox.tsx` consumes `siteResolver` to render a site inside an iframe with `sandbox="allow-scripts"`.
- `lib/starnet/apps/registry.ts` may register a site as an app for the App Store.
