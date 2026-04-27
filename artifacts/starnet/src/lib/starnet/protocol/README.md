# Protocol

Networking foundation: peer wire, discovery, replication, consensus, BFT.

## Files
- `sgn-protocol.ts` — `sgnProtocolEngine` singleton. WebRTC data-channel wire. Public API: `sendMessage(peerId, type, payload)`, `broadcast(type, payload)`, `onMessage(type, handler)`, `getConnectedPeers()`. Message types are a fixed enum (`"search"`, `"messaging"`, `"peer-discovery"`, ...).
- `sgn-message-crypto.ts` — per-message AES-GCM seal + ECDSA signature on top of the wire.
- `peer-discovery.ts` — `peerDiscovery` singleton. Capability-based lookup. `findPeersWithCapability("search")`, `getKnownPeers()`, etc.
- `peer-discovery-kademlia.ts` — Kademlia XOR routing math. Pure.
- `peer-discovery-routing-table.ts` — k-bucket routing table.
- `peer-discovery-wire.ts` — request/response framing for FIND_NODE / FIND_VALUE.
- `peer-discovery-types.ts` — shared peer + bucket types.
- `bootstrap-service.ts` — initial peer-set seeding from rendezvous nodes.
- `distributed-routing.ts` — multi-hop routing across the SGN with per-hop signatures.
- `consensus.ts` — proposal / vote / commit (`consensusEngine`).
- `bft-layer.ts` — Byzantine-fault-tolerant majority on top of consensus.
- `eclipse-protection.ts` — defends discovery from eclipse attacks (peer-set diversification, IP-bucketing).
- `message-replication.ts` + `message-replication-types.ts` — gossip-style anti-entropy for late peers.

## Public surface
Re-exported via `@/lib/starnet/protocol`.

## Tests
`peer-discovery-kademlia.test.ts`, `peer-discovery-routing-table.test.ts`, `peer-discovery-wire.test.ts`, `sgn-message-crypto.test.ts`, `message-replication-types.test.ts`.
