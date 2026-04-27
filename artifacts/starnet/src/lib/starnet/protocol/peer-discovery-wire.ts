/**
 * ═══════════════════════════════════════════════════════════════
 * Peer-Discovery Wire Messages
 * ═══════════════════════════════════════════════════════════════
 *
 * Type contracts for the peer-list request/response exchange the
 * discovery engine performs over SGN's `search` channel. Pure data —
 * no runtime imports — so the discovery engine and any unit tests
 * can both pull the contract from one source of truth.
 *
 * The exchange uses the shared {@link RequestCorrelator} pattern:
 * the requester generates a fresh `requestId`, the responder echoes
 * it verbatim, and both sides validate the discriminator with
 * {@link isPeerDiscoveryWireMsg} before touching any other field.
 */

import type { PeerCapability } from "./peer-discovery-types"

// ═══════════════════════════════════════════════════════════════
// CORE TYPES
// ═══════════════════════════════════════════════════════════════

/**
 * One entry in a `peer-list-response`. A trimmed snapshot of
 * {@link DiscoveredPeer} that omits volatile fields (latency,
 * reputation, lastSeen) — those are observed locally on the
 * receiving side once a connection is attempted.
 */
export interface PeerListEntry {
  peerId: string
  publicKey: string
  address: string
  capabilities: PeerCapability[]
}

// ═══════════════════════════════════════════════════════════════
// WIRE MESSAGES — discriminated union exchanged over SGN
// ═══════════════════════════════════════════════════════════════

export interface PeerListRequestMsg {
  type: "peer-list-request"
  /** Local peer id of the requester (informational only). */
  requesterId: string
  /**
   * Correlation id echoed back by the responder so the requester
   * can match the response to a specific awaiting promise.
   * See `core/request-correlation.ts`.
   */
  requestId: string
}

export interface PeerListResponseMsg {
  type: "peer-list-response"
  peers: PeerListEntry[]
  /** Correlation id copied from the originating {@link PeerListRequestMsg}. */
  requestId: string
}

/**
 * Any payload the peer-discovery engine recognises on the SGN
 * `search` channel.
 */
export type PeerDiscoveryWireMsg = PeerListRequestMsg | PeerListResponseMsg

/**
 * Type guard — returns `true` iff the payload is a recognised
 * peer-discovery wire message. Keeps the engine's switch statement
 * exhaustive without forcing it to trust untyped `unknown` payloads.
 */
export function isPeerDiscoveryWireMsg(
  payload: unknown,
): payload is PeerDiscoveryWireMsg {
  if (typeof payload !== "object" || payload === null) return false
  const t = (payload as { type?: unknown }).type
  return t === "peer-list-request" || t === "peer-list-response"
}

// ═══════════════════════════════════════════════════════════════
// TUNABLES
// ═══════════════════════════════════════════════════════════════

/**
 * Hard cap on the number of peer entries returned in a single
 * `peer-list-response`. Keeps the wire message bounded.
 */
export const MAX_PEER_LIST_RESPONSE = 50

/**
 * How long {@link PeerDiscoveryEngine.requestPeersFromConnection}
 * waits for a `peer-list-response` before giving up. Exceeding
 * this is non-fatal — the round simply ends with no new peers.
 */
export const PEER_LIST_TIMEOUT_MS = 5_000
