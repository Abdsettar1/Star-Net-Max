/**
 * ═══════════════════════════════════════════════════════════════
 * Peer Discovery Engine — Kademlia-style DHT over SGN
 * ═══════════════════════════════════════════════════════════════
 *
 * Discovers peers via the distributed signaling layer, maintains a
 * 256-bucket Kademlia routing table over them, periodically pings
 * connected peers to update latency / reputation, and prunes stale
 * entries. Acts as the directory the rest of the stack queries when
 * it needs a peer with a particular capability (storage, relay, etc).
 *
 * Implementation is split for readability:
 *   - `peer-discovery-types.ts`     — types + tunables + defaults
 *   - `peer-discovery-kademlia.ts`  — pure DHT math helpers
 *   - `peer-discovery.ts`           — this file — engine + singleton
 */

import { RequestCorrelator, RequestTimeoutError, logger } from "../core"
import { distributedSignaling } from "./signaling"
import { sgnProtocolEngine } from "./sgn-protocol"

import {
  calculateDistance,
  calculateVariance,
  mapCapabilities,
} from "./peer-discovery-kademlia"
import { RoutingTable } from "./peer-discovery-routing-table"
import {
  ALPHA,
  DEFAULT_DISCOVERY_CONFIG,
  LATENCY_HISTORY_LIMIT,
  PEER_TIMEOUT_MS,
  PING_INTERVAL_MS,
  REPUTATION_BOOTSTRAP,
  REPUTATION_FAIR_DELTA,
  REPUTATION_FAIR_FLOOR,
  REPUTATION_FAIR_LATENCY_MS,
  REPUTATION_GOOD_DELTA,
  REPUTATION_GOOD_LATENCY_MS,
  REPUTATION_NEUTRAL,
  REPUTATION_POOR_DELTA,
  REPUTATION_STABILITY_BONUS,
  REPUTATION_STABILITY_SAMPLES,
  REPUTATION_STABILITY_VARIANCE_THRESHOLD,
  STALE_MULTIPLIER,
  type DiscoveredPeer,
  type DiscoveryConfig,
  type PeerCapability,
  type PeerDiscoveryStats,
} from "./peer-discovery-types"
import {
  MAX_PEER_LIST_RESPONSE,
  PEER_LIST_TIMEOUT_MS,
  isPeerDiscoveryWireMsg,
  type PeerListEntry,
  type PeerListResponseMsg,
} from "./peer-discovery-wire"

// Re-export the type surface so existing imports
// `from "@/lib/starnet/protocol/peer-discovery"` keep working.
export type {
  DiscoveredPeer,
  DiscoveryConfig,
  PeerCapability,
  PeerDiscoveryStats,
  RoutingTableEntry,
} from "./peer-discovery-types"

class PeerDiscoveryEngine {
  private localPeerId = ""
  private discoveredPeers: Map<string, DiscoveredPeer> = new Map()
  private routingTable = new RoutingTable()
  private config: DiscoveryConfig = { ...DEFAULT_DISCOVERY_CONFIG }
  private discoveryInterval: ReturnType<typeof setInterval> | null = null
  private pingInterval: ReturnType<typeof setInterval> | null = null
  private isRunning = false
  private onPeerDiscovered: ((peer: DiscoveredPeer) => void)[] = []
  private onPeerLost: ((peerId: string) => void)[] = []
  private peerLatencyMap: Map<string, number[]> = new Map()

  /**
   * Tracks in-flight `peer-list-request` exchanges so the matching
   * `peer-list-response` can resolve the awaiting discovery round.
   * See `peer-discovery-wire.ts` and `core/request-correlation.ts`.
   */
  private peerListCorrelator = new RequestCorrelator<PeerListResponseMsg>()
  /** Unsubscribe handle for the SGN `search`-channel listener. */
  private unsubscribeSearch: (() => void) | null = null

  // ============================================
  // LIFECYCLE
  // ============================================

  async initialize(peerId: string, config?: Partial<DiscoveryConfig>): Promise<void> {
    this.localPeerId = peerId
    if (config) this.config = { ...this.config, ...config }
    logger.log(
      "INFO",
      "PeerDiscovery",
      "Initializing with peer ID:",
      peerId.substring(0, 16),
    )
  }

  async start(): Promise<void> {
    if (this.isRunning) return
    this.isRunning = true

    logger.log("INFO", "PeerDiscovery", "Starting real P2P discovery...")

    this.setupMessageHandlers()
    await this.discoverFromDHT()

    this.discoveryInterval = setInterval(async () => {
      await this.runDiscoveryRound()
    }, this.config.discoveryInterval)

    this.pingInterval = setInterval(async () => {
      await this.pingAllPeers()
    }, PING_INTERVAL_MS)

    await this.runDiscoveryRound()
  }

  stop(): void {
    this.isRunning = false
    if (this.discoveryInterval) {
      clearInterval(this.discoveryInterval)
      this.discoveryInterval = null
    }
    if (this.pingInterval) {
      clearInterval(this.pingInterval)
      this.pingInterval = null
    }
    if (this.unsubscribeSearch) {
      this.unsubscribeSearch()
      this.unsubscribeSearch = null
    }
    // Unblock any awaiting `requestPeersFromConnection` callers
    // instead of leaving them dangling on the timeout.
    this.peerListCorrelator.rejectAll("PeerDiscoveryEngine stopped")
    logger.log("INFO", "PeerDiscovery", "Stopped")
  }

  // ============================================
  // WIRE HANDLERS (private)
  // ============================================

  /**
   * Wire the SGN `search` channel to handle the two peer-discovery
   * message variants. All payloads are validated through
   * {@link isPeerDiscoveryWireMsg} — anything else is silently
   * ignored, never coerced.
   *
   * Idempotent: re-calling `start()` after `stop()` re-subscribes
   * cleanly thanks to the {@link unsubscribeSearch} handle.
   */
  private setupMessageHandlers(): void {
    if (this.unsubscribeSearch) return

    this.unsubscribeSearch = sgnProtocolEngine.onMessage(
      "search",
      async (message) => {
        const payload = message.payload
        if (!isPeerDiscoveryWireMsg(payload)) return

        switch (payload.type) {
          case "peer-list-request": {
            const peers: PeerListEntry[] = this.getPeers()
              .slice(0, MAX_PEER_LIST_RESPONSE)
              .map((p) => ({
                peerId: p.id,
                publicKey: p.publicKey,
                address: p.address,
                capabilities: p.capabilities,
              }))

            // Echo the originator's requestId verbatim so the
            // requesting side's correlator can match the response.
            await sgnProtocolEngine.sendMessage(message.senderId, "search", {
              type: "peer-list-response",
              peers,
              requestId: payload.requestId,
            })
            return
          }
          case "peer-list-response": {
            // Always merge any peers we learned about, even if the
            // response is unsolicited or arrives late.
            for (const entry of payload.peers) {
              this.addPeer(this.entryToDiscoveredPeer(entry))
            }
            // Resolve the awaiting `requestPeersFromConnection` if the
            // requestId matches; late duplicates are silently ignored.
            this.peerListCorrelator.resolve(payload.requestId, payload)
            return
          }
        }
      },
    )
  }

  private entryToDiscoveredPeer(entry: PeerListEntry): DiscoveredPeer {
    return {
      id: entry.peerId,
      publicKey: entry.publicKey,
      address: entry.address || `peer://${entry.peerId.substring(0, 16)}`,
      port: 0,
      reputation: REPUTATION_NEUTRAL,
      lastSeen: Date.now(),
      latency: 0,
      capabilities: entry.capabilities,
      zone: "peer-list",
    }
  }

  // ============================================
  // DISCOVERY (private)
  // ============================================

  private async discoverFromDHT(): Promise<void> {
    try {
      logger.log("INFO", "PeerDiscovery", "Discovering peers from DHT...")
      const announcements = await distributedSignaling.discoverPeers()

      for (const announcement of announcements) {
        if (announcement.peerId === this.localPeerId) continue

        const peer: DiscoveredPeer = {
          id: announcement.peerId,
          publicKey: JSON.stringify(announcement.publicKey),
          address:
            announcement.endpoint ||
            `peer://${announcement.peerId.substring(0, 16)}`,
          port: 0,
          reputation: REPUTATION_NEUTRAL,
          lastSeen: announcement.timestamp,
          latency: 0,
          capabilities: mapCapabilities(announcement.capabilities),
          zone: "dht",
        }

        this.addPeer(peer)
      }

      logger.log("INFO", "PeerDiscovery", "Discovered", [
        announcements.length,
        "peers from DHT",
      ])
    } catch (error) {
      logger.log("WARN", "PeerDiscovery", "Failed to discover from DHT:", error)
    }
  }

  private async runDiscoveryRound(): Promise<void> {
    this.pruneStale()

    if (this.discoveredPeers.size < this.config.minPeers) {
      await this.discoverFromDHT()
    }

    const connectedPeers = sgnProtocolEngine.getConnectedPeers()

    for (const connection of connectedPeers.slice(0, ALPHA)) {
      try {
        await this.requestPeersFromConnection(connection.peerId)
      } catch {
        logger.log(
          "WARN",
          "PeerDiscovery",
          "Failed to request peers from:",
          connection.peerId.substring(0, 16),
        )
      }
    }

    await this.connectToUnconnectedPeers()
  }

  /**
   * Send a `peer-list-request` to a single connected peer and await
   * the matching `peer-list-response` via {@link peerListCorrelator}.
   * Returns the number of new peers learned from the response, or 0
   * on timeout / send failure.
   */
  private async requestPeersFromConnection(peerId: string): Promise<number> {
    const requestId = this.peerListCorrelator.generateId()
    const awaitResponse = this.peerListCorrelator.await(
      requestId,
      PEER_LIST_TIMEOUT_MS,
    )

    try {
      await sgnProtocolEngine.sendMessage(peerId, "search", {
        type: "peer-list-request",
        requesterId: this.localPeerId,
        requestId,
      })
    } catch {
      // Cancel the pending await rather than waiting for the timeout
      // when we already know the request never left the building.
      this.peerListCorrelator.reject(
        requestId,
        new Error("Failed to send peer-list-request"),
      )
      return 0
    }

    try {
      const response = await awaitResponse
      // The response handler in `setupMessageHandlers` already merged
      // the entries into the discovered-peer map; we just report how
      // many were on the wire so callers can log progress.
      return response.peers.length
    } catch (err) {
      if (err instanceof RequestTimeoutError) {
        logger.log(
          "INFO",
          "PeerDiscovery",
          "Peer-list request timed out:",
          peerId.substring(0, 16),
        )
      }
      return 0
    }
  }

  private async connectToUnconnectedPeers(): Promise<void> {
    const connectedPeerIds = new Set(
      sgnProtocolEngine.getConnectedPeers().map((p) => p.peerId),
    )

    const unconnectedPeers = Array.from(this.discoveredPeers.values()).filter(
      (peer) =>
        !connectedPeerIds.has(peer.id) &&
        Date.now() - peer.lastSeen < PEER_TIMEOUT_MS,
    )

    for (const peer of unconnectedPeers.slice(0, ALPHA)) {
      try {
        logger.log(
          "INFO",
          "PeerDiscovery",
          "Attempting connection to:",
          peer.id.substring(0, 16),
        )
        await sgnProtocolEngine.connectToPeer(peer.id)
        peer.lastSeen = Date.now()
      } catch {
        logger.log(
          "WARN",
          "PeerDiscovery",
          "Failed to connect to peer:",
          peer.id.substring(0, 16),
        )
        // Don't remove yet — will be pruned if it stays stale.
      }
    }
  }

  // ============================================
  // PING / REPUTATION (private)
  // ============================================

  private async pingAllPeers(): Promise<void> {
    const connectedPeers = sgnProtocolEngine.getConnectedPeers()

    for (const connection of connectedPeers) {
      const startTime = Date.now()
      await sgnProtocolEngine.sendMessage(connection.peerId, "ping", {
        timestamp: startTime,
      })

      const peer = this.discoveredPeers.get(connection.peerId)
      if (peer) {
        peer.latency = connection.latency
        peer.lastSeen = Date.now()

        const history = this.peerLatencyMap.get(connection.peerId) || []
        history.push(connection.latency)
        if (history.length > LATENCY_HISTORY_LIMIT) history.shift()
        this.peerLatencyMap.set(connection.peerId, history)

        this.updateReputation(peer, connection)
      }
    }
  }

  private updateReputation(
    peer: DiscoveredPeer,
    connection: { latency: number; status: string },
  ): void {
    const latencyHistory = this.peerLatencyMap.get(peer.id) || []

    if (
      connection.latency < REPUTATION_GOOD_LATENCY_MS &&
      connection.status === "connected"
    ) {
      peer.reputation = Math.min(100, peer.reputation + REPUTATION_GOOD_DELTA)
    } else if (connection.latency < REPUTATION_FAIR_LATENCY_MS) {
      peer.reputation = Math.max(
        REPUTATION_FAIR_FLOOR,
        peer.reputation + REPUTATION_FAIR_DELTA,
      )
    } else {
      peer.reputation = Math.max(0, peer.reputation + REPUTATION_POOR_DELTA)
    }

    if (latencyHistory.length >= REPUTATION_STABILITY_SAMPLES) {
      const variance = calculateVariance(latencyHistory)
      if (variance < REPUTATION_STABILITY_VARIANCE_THRESHOLD) {
        peer.reputation = Math.min(
          100,
          peer.reputation + REPUTATION_STABILITY_BONUS,
        )
      }
    }
  }

  // ============================================
  // ROUTING TABLE (private)
  // ============================================

  private addPeer(peer: DiscoveredPeer): void {
    if (peer.id === this.localPeerId) return
    if (this.discoveredPeers.size >= this.config.maxPeers) return

    const existing = this.discoveredPeers.get(peer.id)
    if (existing) {
      existing.lastSeen = Date.now()
      existing.capabilities = peer.capabilities
      return
    }

    this.discoveredPeers.set(peer.id, peer)
    this.updateRoutingTable(peer)
    this.onPeerDiscovered.forEach((cb) => cb(peer))

    logger.log("INFO", "PeerDiscovery", "Added peer:", [
      peer.id.substring(0, 16),
      "Total:",
      this.discoveredPeers.size,
    ])
  }

  private updateRoutingTable(peer: DiscoveredPeer): void {
    if (!this.config.enableDHT) return
    this.routingTable.upsert(this.localPeerId, peer.id)
  }

  private pruneStale(): void {
    const now = Date.now()
    const staleThreshold = PEER_TIMEOUT_MS * STALE_MULTIPLIER

    for (const [peerId, peer] of this.discoveredPeers) {
      if (now - peer.lastSeen > staleThreshold) {
        this.discoveredPeers.delete(peerId)
        this.peerLatencyMap.delete(peerId)
        this.onPeerLost.forEach((cb) => cb(peerId))
        logger.log(
          "INFO",
          "PeerDiscovery",
          "Removed stale peer:",
          peerId.substring(0, 16),
        )
      }
    }
  }

  // ============================================
  // PUBLIC LOOKUPS
  // ============================================

  /** Kademlia closest-peer lookup. */
  findClosestPeers(targetId: string, count = 10): DiscoveredPeer[] {
    return Array.from(this.discoveredPeers.values())
      .map((peer) => ({
        peer,
        distance: calculateDistance(targetId, peer.id),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, count)
      .map((item) => item.peer)
  }

  findPeersWithCapability(capability: PeerCapability): DiscoveredPeer[] {
    return Array.from(this.discoveredPeers.values()).filter((peer) =>
      peer.capabilities.includes(capability),
    )
  }

  getPeers(): DiscoveredPeer[] {
    return Array.from(this.discoveredPeers.values())
  }

  getPeer(peerId: string): DiscoveredPeer | undefined {
    return this.discoveredPeers.get(peerId)
  }

  getStats(): PeerDiscoveryStats {
    const peers = Array.from(this.discoveredPeers.values())
    const now = Date.now()

    const activePeers = peers.filter((p) => now - p.lastSeen < PEER_TIMEOUT_MS)
    const connectedPeers = sgnProtocolEngine.getConnectedPeers().length

    const capabilities: Record<PeerCapability, number> = {
      relay: 0,
      storage: 0,
      search: 0,
      bridge: 0,
      validator: 0,
    }
    for (const peer of peers) {
      for (const cap of peer.capabilities) {
        capabilities[cap]++
      }
    }

    const avgLatency =
      activePeers.length > 0
        ? activePeers.reduce((sum, p) => sum + p.latency, 0) / activePeers.length
        : 0
    const avgReputation =
      peers.length > 0
        ? peers.reduce((sum, p) => sum + p.reputation, 0) / peers.length
        : 0

    return {
      totalPeers: peers.length,
      activePeers: activePeers.length,
      connectedPeers,
      capabilities,
      averageLatency: Math.round(avgLatency),
      averageReputation: Math.round(avgReputation),
    }
  }

  // ============================================
  // SUBSCRIPTIONS
  // ============================================

  onDiscover(callback: (peer: DiscoveredPeer) => void): () => void {
    this.onPeerDiscovered.push(callback)
    return () => {
      const idx = this.onPeerDiscovered.indexOf(callback)
      if (idx > -1) this.onPeerDiscovered.splice(idx, 1)
    }
  }

  onLost(callback: (peerId: string) => void): () => void {
    this.onPeerLost.push(callback)
    return () => {
      const idx = this.onPeerLost.indexOf(callback)
      if (idx > -1) this.onPeerLost.splice(idx, 1)
    }
  }

  // ============================================
  // BOOTSTRAP
  // ============================================

  async addBootstrapPeer(
    peerId: string,
    capabilities: PeerCapability[] = ["relay"],
  ): Promise<void> {
    const peer: DiscoveredPeer = {
      id: peerId,
      publicKey: "",
      address: `peer://${peerId.substring(0, 16)}`,
      port: 0,
      reputation: REPUTATION_BOOTSTRAP,
      lastSeen: Date.now(),
      latency: 0,
      capabilities,
      zone: "bootstrap",
    }

    this.addPeer(peer)

    try {
      await sgnProtocolEngine.connectToPeer(peerId)
    } catch (error) {
      logger.log(
        "WARN",
        "PeerDiscovery",
        "Failed to connect to bootstrap peer:",
        error,
      )
    }
  }
}

/** Process-wide singleton. */
export const peerDiscovery = new PeerDiscoveryEngine()
