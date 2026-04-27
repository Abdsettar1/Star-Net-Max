# StarNet — Workspace Documentation

## Overview

**StarNet** is a decentralized internet platform (web app) built on a pnpm + TypeScript monorepo. It bundles a complete client-side stack for a sovereign internet experience: identity, wallet, governance, encrypted messaging, distributed storage, peer-to-peer protocols, FlowVPN, in-browser apps, sites, and a creator/security layer.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Frontend**: React 19 + Vite 7 + Tailwind CSS 4 + Radix UI
- **API framework**: Express 5 (shared `api-server`)
- **Database**: PostgreSQL + Drizzle ORM (optional)
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build (server)**: esbuild (CJS bundle)

## Artifacts

- `artifacts/starnet` — main React + Vite web app at `/` (the StarNet sovereign internet client)
- `artifacts/api-server` — shared Express 5 API at `/api` (health checks today; ready to expand)

## StarNet — Project Modules (`artifacts/starnet/src/lib/starnet/`)

| Module | Purpose |
| --- | --- |
| `core` | Crypto engine, liquid identity, flow economy, request correlation, logger, storage |
| `apps` | In-browser app engine + sandbox + registry + default apps |
| `bridge` | Web2 ↔ Web3 bridge |
| `community` | Community engine |
| `creator` | Creator monitor, intervention, permissions, spiritual security, creator-system |
| `governance` | Governance engine (proposals, votes, capabilities) |
| `messaging` | End-to-end encrypted messaging engine + crypto + demo data |
| `network` | Network manager |
| `protocol` | BFT layer, consensus, peer discovery (Kademlia), eclipse protection, signaling, STUN/TURN, message replication, SGN protocol |
| `search` | Smart search + intent analyzer + value engine + web/web2 search + P2P search transport |
| `sites` | Site registry, resolver, storage, ZIP-based site hosting |
| `storage` | Distributed storage (IndexedDB-backed DAG), encrypted storage |
| `substrate` | Entity store, semantic graph, lifecycle, capability propagation, anomaly detection, invariants, temporal compression |
| `values` | Value engine |
| `vpn` | FlowVPN — circuit crypto, seeds, types, controller |

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks/Zod schemas from OpenAPI
- `pnpm --filter @workspace/db run push` — push DB schema (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally
- `pnpm --filter @workspace/starnet run dev` — run StarNet web app locally

## Recent Changes (April 27, 2026)

The StarNet project was imported from `starnet_max-main.zip` and integrated into the workspace.

### Session 1 — Initial integration + ∞ glyph

1. **Imported the full StarNet codebase** into `artifacts/starnet/` (replacing the empty react-vite scaffold). All source modules — core, apps, bridge, community, creator, governance, messaging, network, protocol, search, sites, storage, substrate, values, vpn — and the entire `components/starnet/*` UI layer (header, dashboard, wallet, governance, vpn, storage, messaging, community, sites, app-store, browser, search, settings, creator sanctum, etc.) are now in place.
2. **Removed the unused `mockup-sandbox` artifact** — StarNet is the user-facing app, no design canvas needed.
3. **Installed all dependencies** with the workspace catalog and security settings (`minimumReleaseAge: 1440` for npm supply-chain defense).
4. **Header redesign — added the ∞ Infinite Power glyph** (`artifacts/starnet/src/components/starnet/header.tsx`):
   - A centered, top-row strip across the header containing the ∞ glyph.
   - Animated emerald → cyan → violet → purple gradient (the green/violet blend the user requested) with a moving `background-position`.
   - Soft radial halo behind it (emerald + violet) for the "infinite power" glow.
   - Two thin horizontal runes (emerald on the left, violet on the right) flanking the symbol.
   - Logo tile re-tinted with an emerald → violet → purple gradient, and the small `SECURE` tagline now reads `SECURE · ∞`.
   - Notification badge re-tinted with the same emerald → violet gradient for cohesion.
5. **Animation keyframes** added to `artifacts/starnet/src/index.css` (`@keyframes infinityShift`) — used by the ∞ glyph for a continuous, calm 6s color flow.

### Session 2 — Hardening: replaced placeholders with real implementations

The user asked for **world-class quality across every module — no fakes, no placeholders**.
The codebase audit found six `TODO` / placeholder hotspots; all are now real implementations.

1. **Real ECDH(P-256) + HKDF-SHA-256 session keys** (`artifacts/starnet/src/lib/starnet/protocol/sgn-message-crypto.ts`)
   - Added `generateEcdhKeyPair`, `exportEcdhPublicKey`, `importEcdhPublicKey`, `deriveSharedKeyEcdh` (ECDH P-256 → HKDF-SHA-256, info `"StarNet/SGN/v1"` → AES-256-GCM session key).
   - Added `verifySignature` and `importEcdsaPublicKey` for SPKI-encoded ECDSA P-256 verifier keys.
   - Renamed the legacy hash-of-ids fallback to `deriveProvisionalKey` and made it actually symmetric in its arguments (lexicographic sort + `\u0001` separator) so the bootstrap window before the ECDH upgrade actually works.
   - All buffer arguments to `crypto.subtle.*` now go through a `toArrayBufferBytes` helper so the new TS 5.7 `Uint8Array<ArrayBufferLike>` typing is satisfied.
   - The internal helper `deriveSharedKey` is preserved as a deprecated alias for source-compat.

2. **Real ECDH key-exchange handshake on every SGN connection** (`artifacts/starnet/src/lib/starnet/protocol/sgn-protocol.ts`, `sgn-protocol-types.ts`)
   - Added `"key-exchange"` SGN message type and `KeyExchangePayload` shape (raw ECDH public key, hex-encoded, `protocolVersion: 1`).
   - `PeerConnection` gained a `keyExchanged: boolean` field.
   - On both ends of `connectToPeer` / `handleIncomingOffer`, the engine installs the provisional key immediately (so the protocol always has *some* AES-GCM key) and schedules `startKeyExchange` from `dataChannel.onopen`.
   - `handleKeyExchange` validates the payload, derives the real session key with `deriveSharedKeyEcdh`, upgrades `connection.encryptionKey`, reciprocates if it received the peer's key first, and drains any payloads queued via `pendingPayloads`.
   - Added `discoverRelayPeers()` which returns peers from the real `peerDiscovery` index, biased so connected peers come first.

3. **Real signature verification in the app registry** (`artifacts/starnet/src/lib/starnet/apps/registry.ts`)
   - Added `canonicalManifestJson(manifest)` (strips `signature`, sorts keys → deterministic bytes for signing).
   - Added `verifyManifestSignature(manifest)` — built-in apps with empty `author.publicKey` are trusted by the registry itself; third-party uploads must present a valid ECDSA P-256 signature over the canonical JSON.
   - `registerApp` now runs both the SVP content gate **and** the signature gate; either failure rejects the registration.

4. **Real peer-relay discovery in the STUN/TURN layer** (`artifacts/starnet/src/lib/starnet/protocol/stun-turn-layer.ts`)
   - `discoverPeerRelays()` was a TODO/no-op; now calls `sgnProtocolEngine.discoverRelayPeers()` and registers the top 3 advertised relays as `turn:peer:<id>` ICE servers with per-session credentials.
   - Falls back gracefully (with a clear log line) when no peer has yet announced the `relay` capability.

5. **Real P2P search fan-out in the legacy `SmartSearch` engine** (`artifacts/starnet/src/lib/starnet/search/engine.ts`)
   - `searchNetwork` now runs `p2pSearchTransport.fanOutQuery(...)` against connected peers, deduplicates by `id`, and converts the modern `SearchResult` shape back into the legacy shape via a `modernResultToLegacy` adapter (the modern `smart-search.ts` already used the transport directly).
   - The cold-start curated security guide is preserved as the *only* synthetic fallback, gated to single-node / no-peer cases and explicitly documented.

6. **Real Web2 → StarNet alternatives lookup** (`artifacts/starnet/src/lib/starnet/search/web2-bridge.ts`)
   - `findAlternatives(url)` was a single hard-coded placeholder; now extracts the service name from the host, maps well-known web2 services (facebook/twitter/whatsapp/telegram/dropbox/paypal …) to StarNet categories (content/communication/storage/finance), and queries `appRegistry.getAppsByCategory` + `appRegistry.searchApps` for real matches keyed by app id.

7. **Honest documentation for FlowVPN seed lists** (`artifacts/starnet/src/lib/starnet/vpn/flow-vpn-seeds.ts`)
   - Header doc rewritten to clarify the seeds are a *cold-start fallback only* — the engine always prefers peers that announced the matching capability via SGN peer-discovery, and the seed list is a curated geographic / jurisdictional spread until a directory authority is online.

8. **Tests rewritten for the new crypto surface** (`artifacts/starnet/src/lib/starnet/protocol/sgn-message-crypto.test.ts`)
   - Old tests that locked in the placeholder behavior were replaced with:
     - real ECDH agreement round-trip across two key pairs,
     - public-key raw export/import round-trip,
     - distinct counterparty produces a different key,
     - `verifySignature` true / false / malformed-input cases,
     - symmetric `deriveProvisionalKey` round-trip,
     - hex `bytesToHex` ↔ `hexToBytes` inverse + odd-length rejection.

### Verification

- `pnpm --filter @workspace/starnet run typecheck` — **PASSES**, zero TypeScript errors.
- `pnpm --filter @workspace/starnet exec vitest run` — **257 / 257 tests pass** across 18 files.
- Both workflows up:
   - `artifacts/api-server: API Server` on port 8080 (`/api`)
   - `artifacts/starnet: web` on port 20870 (`/`)

### Things to keep in mind

- `lib/api-spec/openapi.yaml` currently exposes only `/healthz`. To add real backend features (governance proposals, wallet syncing, storage manifests, etc.), extend that spec, run codegen, then implement routes in `artifacts/api-server/src/routes/` and call them from the React app via `@workspace/api-client-react`.
- The StarNet client itself stores most state in IndexedDB / encrypted local storage today (no backend dependency), so the app is fully runnable without a database.
- `pnpm-workspace.yaml` keeps `minimumReleaseAge: 1440` — do not lower this; it's the supply-chain defense baseline.

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
