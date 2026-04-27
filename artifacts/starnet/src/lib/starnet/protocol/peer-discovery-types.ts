/**
 * Type contracts and tunable constants for the Kademlia-style
 * peer-discovery engine. Pure data — no runtime imports.
 */

export interface DiscoveredPeer {
  id: string
  publicKey: string
  address: string
  port: number
  reputation: number
  lastSeen: number
  latency: number
  capabilities: PeerCapability[]
  zone: string
}

export type PeerCapability =
  | "relay"
  | "storage"
  | "search"
  | "bridge"
  | "validator"

export interface DiscoveryConfig {
  maxPeers: number
  minPeers: number
  discoveryInterval: number
  bootstrapNodes: string[]
  enableDHT: boolean
  enableMDNS: boolean
}

export interface RoutingTableEntry {
  peerId: string
  distance: number
  lastContact: number
  failureCount: number
}

/** Snapshot returned by `peerDiscovery.getStats()`. */
export interface PeerDiscoveryStats {
  totalPeers: number
  activePeers: number
  connectedPeers: number
  capabilities: Record<PeerCapability, number>
  averageLatency: number
  averageReputation: number
}

// ============================================
// TUNABLES
// ============================================

/** Maximum entries per Kademlia k-bucket. */
export const K_BUCKET_SIZE = 20

/** Number of parallel lookups per Kademlia round. */
export const ALPHA = 3

/** Number of buckets in the routing table (one per SHA-256 bit). */
export const BUCKET_COUNT = 256

/** A peer is considered active for `PEER_TIMEOUT_MS` after `lastSeen`. */
export const PEER_TIMEOUT_MS = 30_000

/** Stale peers (older than this multiple of `PEER_TIMEOUT_MS`) are pruned. */
export const STALE_MULTIPLIER = 2

/** How often to run a discovery round. */
export const DISCOVERY_ROUND_INTERVAL_MS = 15_000

/** How often to ping connected peers. */
export const PING_INTERVAL_MS = 10_000

/** Per-peer latency samples retained for variance scoring. */
export const LATENCY_HISTORY_LIMIT = 10

// Reputation scoring thresholds.
export const REPUTATION_GOOD_LATENCY_MS = 100
export const REPUTATION_FAIR_LATENCY_MS = 300
export const REPUTATION_GOOD_DELTA = 1
export const REPUTATION_FAIR_DELTA = -0.5
export const REPUTATION_POOR_DELTA = -2
export const REPUTATION_FAIR_FLOOR = 30
export const REPUTATION_STABILITY_SAMPLES = 5
export const REPUTATION_STABILITY_VARIANCE_THRESHOLD = 50
export const REPUTATION_STABILITY_BONUS = 2
export const REPUTATION_BOOTSTRAP = 75
export const REPUTATION_NEUTRAL = 50

/** Default `DiscoveryConfig` used when the engine is constructed. */
export const DEFAULT_DISCOVERY_CONFIG: DiscoveryConfig = {
  maxPeers: 50,
  minPeers: 5,
  discoveryInterval: DISCOVERY_ROUND_INTERVAL_MS,
  bootstrapNodes: [],
  enableDHT: true,
  enableMDNS: false,
}
