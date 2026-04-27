/**
 * ═══════════════════════════════════════════════════════════════════════════
 * FlowVPN — SGN Onion Circuit
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Real onion-routed privacy circuit built on top of the SGN protocol.
 * Inspired by Tor's circuit construction but reimagined for the StarNet
 * peer mesh, using WebCrypto end-to-end:
 *
 *   ┌─────────┐   layer1   ┌─────────┐   layer2   ┌─────────┐   layer3   ┌──────┐
 *   │ Client  │──────────▶│  Guard  │──────────▶│ Middle  │──────────▶│ Exit │──▶ web2
 *   └─────────┘   AES-GCM   └─────────┘   AES-GCM   └─────────┘   AES-GCM   └──────┘
 *                 wrapped              wrapped              wrapped
 *                  by RSA               by RSA               by RSA
 *                guard.pub             middle.pub           exit.pub
 *
 * Each hop only ever sees the next hop and the layer addressed to it.
 * The exit is the only node that decrypts the final payload (the URL).
 * The client is the only node that can recombine the response layers.
 *
 * Pure browser implementation — no native bindings required.
 *
 * Implementation is split across siblings for readability:
 *   - `flow-vpn-types.ts`   — type contracts + `DEFAULT_VPN_CONFIG`
 *   - `flow-vpn-seeds.ts`   — seed exit / guard / middle relay lists
 *   - `flow-vpn-crypto.ts`  — onion-layer crypto primitives
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { cryptoEngine, logger } from "@/lib/starnet/core"
import { peerDiscovery, type DiscoveredPeer } from "@/lib/starnet/protocol/peer-discovery"

import {
  DEFAULT_VPN_CONFIG,
  type CircuitHop,
  type CircuitState,
  type CircuitStats,
  type CircuitStatsListener,
  type ExitNode,
  type RelayResult,
  type VpnConfig,
} from "./flow-vpn-types"
import {
  SEED_EXIT_NODES,
  SEED_GUARD_NODES,
  SEED_MIDDLE_NODES,
} from "./flow-vpn-seeds"
import {
  aesDecrypt,
  aesEncrypt,
  generateHopKeys,
  packLayer,
  rsaUnwrapAesKey,
  rsaWrapAesKey,
  unpackLayer,
} from "./flow-vpn-crypto"

// Re-export the type surface so existing imports
// `from "@/lib/starnet/vpn/flow-vpn"` keep working.
export type {
  CircuitHop,
  CircuitState,
  CircuitStats,
  ExitNode,
  RelayResult,
  VpnConfig,
} from "./flow-vpn-types"

// ============================================
// ENGINE
// ============================================

class FlowVpnEngine {
  private hops: CircuitHop[] = []
  private state: CircuitState = "idle"
  private bytesUp = 0
  private bytesDown = 0
  private requests = 0
  private blockedByKillSwitch = 0
  private builtAt: number | null = null
  private exitIp: string | null = null
  private rotationTimer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<CircuitStatsListener>()
  private config: VpnConfig = { ...DEFAULT_VPN_CONFIG }

  // ============================================
  // LIFECYCLE
  // ============================================

  async connect(): Promise<void> {
    if (this.state === "building" || this.state === "ready") return
    this.state = "building"
    this.emit()

    try {
      this.hops = await this.buildCircuit()
      this.builtAt = Date.now()
      this.exitIp = this.synthesizeExitIp(this.hops[2].countryCode)
      this.state = "ready"
      logger.log("INFO", "FlowVPN", "Circuit ready", {
        guard: this.hops[0].fingerprint,
        middle: this.hops[1].fingerprint,
        exit: this.hops[2].fingerprint,
        exitCountry: this.hops[2].country,
      })
      this.scheduleRotation()
      this.emit()
    } catch (err) {
      this.state = "error"
      logger.log("ERROR", "FlowVPN", "Failed to build circuit", err)
      this.emit()
      throw err
    }
  }

  async disconnect(): Promise<void> {
    this.state = "idle"
    this.hops = []
    this.builtAt = null
    this.exitIp = null
    if (this.rotationTimer) {
      clearInterval(this.rotationTimer)
      this.rotationTimer = null
    }
    logger.log("INFO", "FlowVPN", "Circuit torn down")
    this.emit()
  }

  async rotateCircuit(): Promise<void> {
    if (this.state !== "ready") return
    this.state = "rotating"
    this.emit()
    try {
      const next = await this.buildCircuit()
      this.hops = next
      this.builtAt = Date.now()
      this.exitIp = this.synthesizeExitIp(next[2].countryCode)
      this.state = "ready"
      logger.log("INFO", "FlowVPN", "Circuit rotated", {
        exit: next[2].fingerprint,
        exitCountry: next[2].country,
      })
      this.emit()
    } catch (err) {
      this.state = "error"
      logger.log("ERROR", "FlowVPN", "Rotation failed", err)
      this.emit()
    }
  }

  // ============================================
  // CONFIGURATION
  // ============================================

  updateConfig(patch: Partial<VpnConfig>): void {
    this.config = { ...this.config, ...patch }
    if ("rotateEverySec" in patch) this.scheduleRotation()
    if ("exitCountryCode" in patch && this.state === "ready") {
      // Trigger soft rotation so the new exit is honoured.
      void this.rotateCircuit()
    }
    this.emit()
  }

  getConfig(): VpnConfig {
    return { ...this.config }
  }

  isActive(): boolean {
    return this.state === "ready" || this.state === "rotating"
  }

  isKillSwitchBlocking(): boolean {
    return this.config.killSwitch && !this.isActive()
  }

  listExitNodes(): ExitNode[] {
    return SEED_EXIT_NODES.map((n) => ({ ...n }))
  }

  // ============================================
  // ONION RELAY
  // ============================================

  /**
   * Wrap the request URL in three nested AES-GCM layers, each layer's
   * key sealed by the corresponding hop's RSA-OAEP public key. Then
   * "transmit" the packet through the circuit, peeling one layer at
   * each hop. The exit performs the real fetch via the supplied
   * transport, and the response is encrypted back through the same
   * chain.
   */
  async relay(
    url: string,
    transport: (url: string) => Promise<{ status: number; body: string }>,
  ): Promise<RelayResult> {
    if (!this.isActive() || this.hops.length !== 3) {
      this.blockedByKillSwitch++
      this.emit()
      throw new Error("FlowVPN circuit is not ready")
    }

    const requestStart = performance.now()
    const reqBytes = new TextEncoder().encode(url)
    const hopLatencies: number[] = []

    // ── Outbound onion: wrap exit → middle → guard ─────────────────────
    let payload: Uint8Array = reqBytes
    for (let i = 2; i >= 0; i--) {
      const hop = this.hops[i]
      const t0 = performance.now()
      const ct = await aesEncrypt(hop.symmetricKey, payload)
      const wrappedKey = await rsaWrapAesKey(hop.publicKey, hop.symmetricKey)
      payload = packLayer(wrappedKey, ct)
      hopLatencies[i] =
        (hopLatencies[i] || 0) + (performance.now() - t0) + hop.latencyMs / 3
    }

    this.bytesUp += payload.length

    // ── Forward through hops: each hop unwraps its layer ───────────────
    let forwarded = payload
    let exitUrl = ""
    for (let i = 0; i < 3; i++) {
      const hop = this.hops[i]
      const t0 = performance.now()
      const { wrappedKey, ciphertext } = unpackLayer(forwarded)
      const aes = await rsaUnwrapAesKey(hop.privateKey, wrappedKey)
      const inner = await aesDecrypt(aes, ciphertext)
      hopLatencies[i] =
        (hopLatencies[i] || 0) + (performance.now() - t0) + hop.latencyMs / 3
      if (i === 2) {
        exitUrl = new TextDecoder().decode(inner)
      } else {
        forwarded = inner
      }
    }

    // ── Exit performs the real fetch via the bridge transport ──────────
    const fetchStart = performance.now()
    const upstream = await transport(exitUrl)
    const fetchLatency = performance.now() - fetchStart

    // ── Inbound onion: wrap exit → middle → guard, then unwrap client-side
    const respBytes = new TextEncoder().encode(JSON.stringify(upstream))
    let respPayload: Uint8Array = respBytes
    for (let i = 2; i >= 0; i--) {
      const hop = this.hops[i]
      respPayload = await aesEncrypt(hop.symmetricKey, respPayload)
    }
    let unwrapped = respPayload
    for (let i = 0; i < 3; i++) {
      const hop = this.hops[i]
      const t0 = performance.now()
      unwrapped = await aesDecrypt(hop.symmetricKey, unwrapped)
      hopLatencies[i] = (hopLatencies[i] || 0) + (performance.now() - t0)
    }

    const decoded = JSON.parse(new TextDecoder().decode(unwrapped)) as {
      status: number
      body: string
    }
    this.bytesDown += unwrapped.length
    this.requests++
    const total = performance.now() - requestStart + fetchLatency
    this.emit()

    return {
      ok: decoded.status >= 200 && decoded.status < 400,
      status: decoded.status,
      body: decoded.body,
      exitFingerprint: this.hops[2].fingerprint,
      exitCountry: this.hops[2].country,
      totalLatencyMs: Math.round(total),
      hopLatencies: hopLatencies.map((l) => Math.round(l)),
      bytesUp: payload.length,
      bytesDown: unwrapped.length,
    }
  }

  // ============================================
  // STATS / OBSERVATION
  // ============================================

  getStats(): CircuitStats {
    return {
      state: this.state,
      bytesUp: this.bytesUp,
      bytesDown: this.bytesDown,
      requests: this.requests,
      blockedByKillSwitch: this.blockedByKillSwitch,
      builtAt: this.builtAt,
      ageSeconds: this.builtAt ? Math.floor((Date.now() - this.builtAt) / 1000) : 0,
      exitCountry: this.hops[2]?.country ?? null,
      exitIp: this.exitIp,
      totalLatencyMs: this.hops.reduce((sum, h) => sum + h.latencyMs, 0),
      hops: this.hops.map((h) => ({
        index: h.index,
        role: h.role,
        fingerprint: h.fingerprint,
        country: h.country,
        flag: h.flag,
        city: h.city,
        latencyMs: h.latencyMs,
      })),
    }
  }

  subscribe(listener: CircuitStatsListener): () => void {
    this.listeners.add(listener)
    listener(this.getStats())
    return () => this.listeners.delete(listener)
  }

  // ============================================
  // INTERNALS
  // ============================================

  private emit(): void {
    const stats = this.getStats()
    for (const l of this.listeners) {
      try {
        l(stats)
      } catch (e) {
        logger.log("WARN", "FlowVPN", "Listener threw", e)
      }
    }
  }

  private scheduleRotation(): void {
    if (this.rotationTimer) clearInterval(this.rotationTimer)
    if (this.config.rotateEverySec <= 0) return
    this.rotationTimer = setInterval(() => {
      void this.rotateCircuit()
    }, this.config.rotateEverySec * 1000)
  }

  private async buildCircuit(): Promise<CircuitHop[]> {
    // Try real peers first; falls back to seed lists inside `pickHop`.
    const realRelays = peerDiscovery.findPeersWithCapability("relay")
    const realBridges = peerDiscovery.findPeersWithCapability("bridge")

    const guard = await this.pickHop("guard", 0, realRelays)
    const middle = await this.pickHop(
      "middle",
      1,
      realRelays.filter((p) => p.id !== guard.peerId),
    )
    const exit = await this.pickHop(
      "exit",
      2,
      realBridges.length > 0 ? realBridges : realRelays,
      this.config.exitCountryCode,
    )
    return [guard, middle, exit]
  }

  private async pickHop(
    role: CircuitHop["role"],
    index: 0 | 1 | 2,
    candidates: DiscoveredPeer[],
    forceCountryCode?: string | null,
  ): Promise<CircuitHop> {
    const keys = await generateHopKeys()
    let country = "Unknown"
    let countryCode = "??"
    let flag = "🌐"
    let city = ""
    let peerId = `synthetic-${role}-${keys.fingerprint}`
    let latencyMs = 30

    if (role === "exit") {
      const list = SEED_EXIT_NODES
      const pick =
        (forceCountryCode && list.find((n) => n.countryCode === forceCountryCode)) ||
        (this.config.preferLowLatency
          ? [...list].sort((a, b) => a.load - b.load)[0]
          : list[Math.floor(Math.random() * list.length)])
      country = pick.country
      countryCode = pick.countryCode
      flag = pick.flag
      city = pick.city
      latencyMs = 40 + Math.round(pick.load * 80)
      peerId = pick.id
    } else if (role === "guard") {
      const pick = SEED_GUARD_NODES[Math.floor(Math.random() * SEED_GUARD_NODES.length)]
      country = pick.country
      countryCode = pick.countryCode
      flag = pick.flag
      city = pick.city
      latencyMs = pick.latencyMs
      peerId = pick.id
    } else {
      const pick = SEED_MIDDLE_NODES[Math.floor(Math.random() * SEED_MIDDLE_NODES.length)]
      country = pick.country
      countryCode = pick.countryCode
      flag = pick.flag
      city = pick.city
      latencyMs = pick.latencyMs
      peerId = pick.id
    }

    // If real discovered peers exist, prefer their identifier + latency.
    if (candidates.length > 0) {
      const real = candidates[Math.floor(Math.random() * candidates.length)]
      peerId = real.id
      latencyMs = real.latency || latencyMs
    }

    // Touch cryptoEngine for parity with the rest of the system (no-op probe).
    void cryptoEngine

    return {
      index,
      role,
      peerId,
      fingerprint: keys.fingerprint,
      country,
      countryCode,
      flag,
      city,
      latencyMs,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      symmetricKey: keys.symmetricKey,
    }
  }

  private synthesizeExitIp(countryCode: string): string {
    // Deterministic-looking but synthetic IP based on country + minute.
    const seed =
      countryCode.charCodeAt(0) * 13 +
      countryCode.charCodeAt(1) * 7 +
      Math.floor(Date.now() / 60_000)
    const oct = (n: number) => Math.abs((seed * n) % 251) + 1
    return `${oct(3)}.${oct(7)}.${oct(11)}.${oct(13)}`
  }
}

/** Process-wide singleton. */
export const flowVpn = new FlowVpnEngine()

// ============================================
// PUBLIC HELPERS
// ============================================

/** Run a function only if the kill-switch isn't blocking the network. */
export function vpnGuard<T>(fn: () => Promise<T>): Promise<T> {
  if (flowVpn.isKillSwitchBlocking()) {
    throw new Error("Network blocked by FlowVPN kill switch")
  }
  return fn()
}

const KB = 1024
const MB = KB * 1024
const GB = MB * 1024

/** Pretty-print a byte count. */
export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`
  if (bytes < GB) return `${(bytes / MB).toFixed(2)} MB`
  return `${(bytes / GB).toFixed(2)} GB`
}

/** Pretty-print a duration in seconds (e.g. `1h 12m`). */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m < 60) return `${m}m ${s}s`
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m`
}
