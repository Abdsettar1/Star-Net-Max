/**
 * P2P Search Transport
 * ====================
 *
 * Wraps the SGN data channel (`sgnProtocolEngine`) into a typed
 * request/response surface for "ask my connected peers to run this
 * query and send back their best results".
 *
 * Wire protocol (carried inside SGN message `type: "search"`):
 *
 *   request:   { kind: "p2p-query-request",  requestId, query, maxResults }
 *   response:  { kind: "p2p-query-response", requestId, results }
 *
 * Why a dedicated transport module:
 *
 *  - SGN is asynchronous and message-oriented. A request leaves the
 *    engine; a matching response arrives later via a separate
 *    `onMessage` callback. The {@link RequestCorrelator} from
 *    `core/request-correlation.ts` turns that pair into an `await`
 *    that resolves with the typed response or rejects on timeout.
 *  - Each connected peer is queried on its own `requestId`, so a
 *    single slow / disconnecting peer cannot block the others. We
 *    fan out with `Promise.allSettled` and return whichever
 *    responses arrive in time.
 *  - The transport lives outside the engine module so the search
 *    engine itself stays focused on relevance / ranking and can be
 *    unit-tested without WebRTC.
 *
 * Strict typing: payloads are validated at the wire boundary with
 * narrowing helpers (`isQueryRequestPayload` / `isQueryResponsePayload`)
 * before being trusted. A peer that sends a malformed payload is
 * silently ignored.
 */

import { sgnProtocolEngine } from "../protocol/sgn-protocol"
import { peerDiscovery } from "../protocol/peer-discovery"
import {
  RequestCorrelator,
  RequestTimeoutError,
} from "../core/request-correlation"
import { logger } from "../core"

import type { SearchQuery, SearchResult } from "./smart-search-types"

// ============================================
// WIRE TYPES
// ============================================

/** Outbound request asking a peer to run a query. */
export interface P2PQueryRequest {
  kind: "p2p-query-request"
  requestId: string
  query: SearchQuery
  maxResults: number
}

/** Inbound response with that peer's local matches. */
export interface P2PQueryResponse {
  kind: "p2p-query-response"
  requestId: string
  results: SearchResult[]
}

type P2PSearchPayload = P2PQueryRequest | P2PQueryResponse

// ============================================
// TUNABLES
// ============================================

/** Per-peer wait time before we give up on a single peer's response. */
export const P2P_QUERY_TIMEOUT_MS = 2_000

/** Hard cap on the number of peers we ask in one fan-out. */
export const P2P_QUERY_MAX_PEERS = 8

// ============================================
// NARROWING HELPERS
// ============================================

function isP2PSearchPayload(value: unknown): value is P2PSearchPayload {
  if (typeof value !== "object" || value === null) return false
  const obj = value as Record<string, unknown>
  return (
    (obj.kind === "p2p-query-request" || obj.kind === "p2p-query-response") &&
    typeof obj.requestId === "string"
  )
}

function isQueryRequestPayload(
  value: unknown,
): value is P2PQueryRequest {
  return (
    isP2PSearchPayload(value) &&
    value.kind === "p2p-query-request" &&
    typeof value.query === "object" &&
    value.query !== null &&
    typeof value.maxResults === "number"
  )
}

function isQueryResponsePayload(
  value: unknown,
): value is P2PQueryResponse {
  return (
    isP2PSearchPayload(value) &&
    value.kind === "p2p-query-response" &&
    Array.isArray(value.results)
  )
}

// ============================================
// TRANSPORT
// ============================================

export type LocalSearchHandler = (
  query: SearchQuery,
  maxResults: number,
) => Promise<SearchResult[]>

export class P2PSearchTransport {
  private correlator = new RequestCorrelator<P2PQueryResponse>()
  private localHandler: LocalSearchHandler | null = null
  private unsubscribe: (() => void) | null = null

  /**
   * Register the function that answers incoming peer queries with
   * this node's local matches, and start listening on the SGN
   * `"search"` channel. Idempotent — calling twice replaces the
   * previous handler and re-registers the SGN listener.
   */
  install(handler: LocalSearchHandler): void {
    this.localHandler = handler
    this.unsubscribe?.()
    this.unsubscribe = sgnProtocolEngine.onMessage("search", (message) => {
      this.handleIncomingSearch(message.senderId, message.payload).catch(
        (err) => {
          logger.log(
            "ERROR",
            "P2PSearchTransport",
            "Failed to handle incoming search",
            undefined,
            err,
          )
        },
      )
    })
  }

  /** Tear down the SGN listener and unblock any awaiters. */
  uninstall(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.localHandler = null
    this.correlator.rejectAll("P2PSearchTransport uninstalled")
  }

  /**
   * Fan a query out to every currently-connected peer that advertises
   * the `"search"` capability and aggregate whichever responses arrive
   * before {@link P2P_QUERY_TIMEOUT_MS}. Peers that time out, fail to
   * send, or respond with garbage are skipped silently.
   *
   * Returns a flat list of {@link SearchResult} entries already tagged
   * with `source: "network"` by the responder.
   */
  async fanOutQuery(
    query: SearchQuery,
    maxResults: number,
  ): Promise<SearchResult[]> {
    const targets = this.selectTargetPeers()
    if (targets.length === 0) return []

    const collected = await Promise.allSettled(
      targets.map((peerId) => this.queryPeer(peerId, query, maxResults)),
    )

    const merged: SearchResult[] = []
    for (const outcome of collected) {
      if (outcome.status === "fulfilled") {
        merged.push(...outcome.value)
      }
    }
    return merged
  }

  /**
   * Pick at most {@link P2P_QUERY_MAX_PEERS} connected peers to ask.
   * Prefers peers advertising the `"search"` capability and falls back
   * to any connected peer if none advertise it (early-network case).
   */
  private selectTargetPeers(): string[] {
    const connected = new Set(
      sgnProtocolEngine.getConnectedPeers().map((p) => p.peerId),
    )
    if (connected.size === 0) return []

    const searchCapable = peerDiscovery
      .findPeersWithCapability("search")
      .map((p) => p.id)
      .filter((id) => connected.has(id))

    const pool = searchCapable.length > 0 ? searchCapable : Array.from(connected)
    return pool.slice(0, P2P_QUERY_MAX_PEERS)
  }

  /** Send one request to one peer and await its single response. */
  private async queryPeer(
    peerId: string,
    query: SearchQuery,
    maxResults: number,
  ): Promise<SearchResult[]> {
    const requestId = this.correlator.generateId()
    const payload: P2PQueryRequest = {
      kind: "p2p-query-request",
      requestId,
      query,
      maxResults,
    }

    // Register the awaiter BEFORE sending so we can never miss an
    // unusually fast response. Attach a no-op catch immediately so a
    // synchronous rejection on send failure does not surface as an
    // unhandled rejection before the `try` block below picks it up.
    const awaiter = this.correlator.await(requestId, P2P_QUERY_TIMEOUT_MS)
    awaiter.catch(() => {
      /* swallowed; the real handler below also catches */
    })

    const send = await sgnProtocolEngine.sendMessage(peerId, "search", payload)
    if (send.status === "failed") {
      this.correlator.reject(requestId, new Error(`send failed to ${peerId}`))
      return []
    }

    try {
      const response = await awaiter
      return Array.isArray(response.results) ? response.results : []
    } catch (err) {
      if (!(err instanceof RequestTimeoutError)) {
        logger.log(
          "WARN",
          "P2PSearchTransport",
          "queryPeer failed",
          { peerId: peerId.substring(0, 16) },
          err,
        )
      }
      return []
    }
  }

  /**
   * Dispatcher for the SGN `"search"` channel. Routes responses into
   * the correlator and runs the local handler for incoming requests.
   */
  private async handleIncomingSearch(
    senderId: string,
    rawPayload: unknown,
  ): Promise<void> {
    if (isQueryResponsePayload(rawPayload)) {
      this.correlator.resolve(rawPayload.requestId, rawPayload)
      return
    }

    if (!isQueryRequestPayload(rawPayload)) {
      // Other "search" sub-protocols (e.g. legacy broadcasts) are not
      // ours; ignore quietly.
      return
    }

    if (!this.localHandler) return

    const results = await this.localHandler(
      rawPayload.query,
      rawPayload.maxResults,
    )

    const response: P2PQueryResponse = {
      kind: "p2p-query-response",
      requestId: rawPayload.requestId,
      results: results.slice(0, rawPayload.maxResults),
    }

    await sgnProtocolEngine.sendMessage(senderId, "search", response)
  }

  /** Number of in-flight peer queries. Inspector only. */
  pendingCount(): number {
    return this.correlator.pendingCount()
  }
}

/** Process-wide singleton. */
export const p2pSearchTransport = new P2PSearchTransport()
