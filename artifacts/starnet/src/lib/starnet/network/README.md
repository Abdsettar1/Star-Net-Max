# Network

High-level network status surface for the UI.

## Files
- `network-manager.ts` — `networkManager` singleton. Aggregates state from `sgnProtocolEngine` + `peerDiscovery` + `consensusEngine` into a single `NetworkStatus` ({ online, peers, latencyMs, region, …}). Emits typed `NetworkEvent`s for components to subscribe to.

## Public surface
Re-exported via `@/lib/starnet`.

## Integration
- `components/starnet/browser-chrome.tsx` displays peer count + online indicator from `networkManager`.
- `components/starnet/network-status.tsx` (when present) renders detailed stats.
