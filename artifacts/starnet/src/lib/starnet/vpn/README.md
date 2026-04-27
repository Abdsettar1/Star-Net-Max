# VPN

Flow-paid peer-to-peer VPN tunnel. Users spend Flow tokens; relay peers earn them.

## Files
- `flow-vpn-types.ts` — `VpnSession`, `VpnRelayProfile`, `VpnTunnelState`, `VpnPaymentReceipt`.
- `flow-vpn-crypto.ts` — per-session AES-GCM tunnel + ECDSA relay attestation.
- `flow-vpn-seeds.ts` — initial relay seed list.
- `flow-vpn.ts` — `flowVpn` singleton. Public API: `startSession(relayId)`, `stopSession(sessionId)`, `getActiveSessions()`. Settles a `vpn_session` Flow transaction on stop.

## Public surface
Imported directly from `@/lib/starnet/vpn/flow-vpn`.

## Tests
`flow-vpn-crypto.test.ts`.

## Integration
- `core/flow-economy.ts` accepts `vpn_session` as a transaction kind.
- `components/starnet/vpn-panel.tsx` (when present) drives the UI.
