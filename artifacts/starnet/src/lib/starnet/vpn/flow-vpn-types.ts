/**
 * Type contracts for FlowVPN — the SGN onion-routed circuit.
 * Pure data — no runtime imports.
 */

export type CircuitState = "idle" | "building" | "ready" | "rotating" | "error"

export interface CircuitHop {
  index: 0 | 1 | 2
  role: "guard" | "middle" | "exit"
  peerId: string
  fingerprint: string
  country: string
  countryCode: string
  flag: string
  city: string
  latencyMs: number
  publicKey: CryptoKey
  privateKey: CryptoKey
  symmetricKey: CryptoKey
}

export interface ExitNode {
  id: string
  country: string
  countryCode: string
  flag: string
  city: string
  bandwidthMbps: number
  load: number
}

export interface CircuitStats {
  state: CircuitState
  bytesUp: number
  bytesDown: number
  requests: number
  blockedByKillSwitch: number
  builtAt: number | null
  ageSeconds: number
  exitCountry: string | null
  exitIp: string | null
  totalLatencyMs: number
  hops: Array<{
    index: number
    role: CircuitHop["role"]
    fingerprint: string
    country: string
    flag: string
    city: string
    latencyMs: number
  }>
}

export interface VpnConfig {
  /** When true, no traffic flows unless the circuit is `ready`. */
  killSwitch: boolean
  /** Seconds between automatic circuit rotations; ≤ 0 disables auto-rotation. */
  rotateEverySec: number
  /** Two-letter exit-country code, or `null` for auto-pick by load. */
  exitCountryCode: string | null
  /** When true, prefer the lowest-load exit; otherwise pick at random. */
  preferLowLatency: boolean
}

export interface RelayResult {
  ok: boolean
  status: number
  body: string
  exitFingerprint: string
  exitCountry: string
  totalLatencyMs: number
  hopLatencies: number[]
  bytesUp: number
  bytesDown: number
}

/** Listener signature for `flowVpn.subscribe`. */
export type CircuitStatsListener = (stats: CircuitStats) => void

/** Default `VpnConfig` for a fresh engine. */
export const DEFAULT_VPN_CONFIG: VpnConfig = {
  killSwitch: true,
  rotateEverySec: 600,
  exitCountryCode: null,
  preferLowLatency: true,
}
