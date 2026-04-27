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

### What changed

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
5. **Animation keyframes** added to `artifacts/starnet/src/index.css`:
   ```css
   @keyframes infinityShift {
     0%   { background-position: 0% 50%; }
     100% { background-position: 200% 50%; }
   }
   ```
   Used by the ∞ glyph for a continuous, calm 6s color flow.
6. **Verified build health** — `pnpm run typecheck` passes across all workspace packages (libs, api-server, starnet, scripts), zero TypeScript errors.
7. **Both workflows running**:
   - `artifacts/api-server: API Server` on port 8080 (`/api`)
   - `artifacts/starnet: web` on port 20870 (`/`)

### Things to keep in mind

- `lib/api-spec/openapi.yaml` currently exposes only `/healthz`. To add real backend features (governance proposals, wallet syncing, storage manifests, etc.), extend that spec, run codegen, then implement routes in `artifacts/api-server/src/routes/` and call them from the React app via `@workspace/api-client-react`.
- The StarNet client itself stores most state in IndexedDB / encrypted local storage today (no backend dependency), so the app is fully runnable without a database.
- `pnpm-workspace.yaml` keeps `minimumReleaseAge: 1440` — do not lower this; it's the supply-chain defense baseline.

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
