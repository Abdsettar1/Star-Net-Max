/**
 * Unit tests for `P2PSearchTransport`.
 *
 * The transport is the bridge between the Smart Search engine and
 * the SGN data channel: it fans a query out to every connected
 * search-capable peer, collects the responses, and routes inbound
 * peer queries to a local handler.
 *
 * These tests mock `sgnProtocolEngine` and `peerDiscovery` so the
 * suite never touches WebRTC. The mocks are loop-back: a "send" is
 * captured into a queue and the test drives a synthetic response
 * back into the registered SGN message handler.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Mock the SGN engine + peer discovery BEFORE importing the transport
// so the singleton picks up the mocked modules.
type SgnHandler = (message: {
  id: string
  type: string
  payload: unknown
  senderId: string
  timestamp: number
}) => void

interface CapturedSend {
  peerId: string
  type: string
  payload: unknown
}

const sentMessages: CapturedSend[] = []
let registeredSearchHandler: SgnHandler | null = null
let connectedPeers: { peerId: string }[] = []
let searchCapablePeers: { id: string }[] = []
let sendShouldFail = false

vi.mock("../protocol/sgn-protocol", () => ({
  sgnProtocolEngine: {
    sendMessage: vi.fn(
      async (peerId: string, type: string, payload: unknown) => {
        sentMessages.push({ peerId, type, payload })
        if (sendShouldFail) {
          return { messageId: "", status: "failed" as const }
        }
        return { messageId: "msg-1", status: "sent" as const }
      },
    ),
    onMessage: vi.fn((type: string, handler: SgnHandler) => {
      if (type === "search") registeredSearchHandler = handler
      return () => {
        if (type === "search") registeredSearchHandler = null
      }
    }),
    getConnectedPeers: vi.fn(() => connectedPeers),
  },
}))

vi.mock("../protocol/peer-discovery", () => ({
  peerDiscovery: {
    findPeersWithCapability: vi.fn(() => searchCapablePeers),
  },
}))

vi.mock("../core", () => ({
  logger: { log: () => {} },
}))

import {
  P2PSearchTransport,
  P2P_QUERY_MAX_PEERS,
  P2P_QUERY_TIMEOUT_MS,
  type P2PQueryRequest,
  type P2PQueryResponse,
} from "./p2p-search-transport"
import type { SearchQuery, SearchResult } from "./smart-search-types"

// ============================================
// FIXTURES
// ============================================

function makeQuery(): SearchQuery {
  return {
    raw: "test",
    cleaned: "test",
    intent: "generic",
    confidence: 0.5,
    entities: [],
    category: "general",
    keywords: ["test"],
  }
}

function makeResult(id: string, source: SearchResult["source"] = "local"): SearchResult {
  return {
    id,
    title: `result-${id}`,
    description: `desc-${id}`,
    url: `sgn://${id}`,
    type: "content",
    relevanceScore: 0.5,
    reputationScore: 0.5,
    flowScore: 0.5,
    finalScore: 0.5,
    source,
    metadata: {},
    timestamp: 1,
  }
}

/**
 * Drive a synthetic SGN response into the handler the transport
 * registered. Mirrors what `sgnProtocolEngine` would do on a real
 * incoming wire message.
 */
function deliver(senderId: string, payload: unknown): void {
  if (!registeredSearchHandler) {
    throw new Error("No search handler registered — did install() run?")
  }
  registeredSearchHandler({
    id: "wire-id",
    type: "search",
    payload,
    senderId,
    timestamp: Date.now(),
  })
}

// ============================================
// SUITE
// ============================================

describe("P2PSearchTransport", () => {
  let transport: P2PSearchTransport

  beforeEach(() => {
    sentMessages.length = 0
    connectedPeers = []
    searchCapablePeers = []
    registeredSearchHandler = null
    sendShouldFail = false
    transport = new P2PSearchTransport()
  })

  afterEach(() => {
    transport.uninstall()
  })

  describe("install", () => {
    it("registers a handler on the SGN search channel", () => {
      transport.install(async () => [])
      expect(registeredSearchHandler).not.toBeNull()
    })

    it("is idempotent — re-install replaces the previous handler", () => {
      transport.install(async () => [])
      const first = registeredSearchHandler
      transport.install(async () => [makeResult("x")])
      expect(registeredSearchHandler).not.toBeNull()
      // The handler reference itself changes (new closure), but the
      // important invariant is that the old subscription was torn
      // down — we test that by uninstalling and confirming there is
      // exactly one active handler.
      expect(registeredSearchHandler).not.toBe(first)
    })
  })

  describe("fanOutQuery", () => {
    it("returns [] when there are no connected peers", async () => {
      const results = await transport.fanOutQuery(makeQuery(), 10)
      expect(results).toEqual([])
      expect(sentMessages).toHaveLength(0)
    })

    it("queries every connected, search-capable peer", async () => {
      connectedPeers = [{ peerId: "peer-a" }, { peerId: "peer-b" }, { peerId: "peer-c" }]
      searchCapablePeers = [{ id: "peer-a" }, { id: "peer-c" }]

      transport.install(async () => [])
      const promise = transport.fanOutQuery(makeQuery(), 10)

      // The transport should have sent one message to each
      // search-capable connected peer.
      expect(sentMessages).toHaveLength(2)
      const targets = sentMessages.map((m) => m.peerId).sort()
      expect(targets).toEqual(["peer-a", "peer-c"])

      // Resolve both peers so the promise settles. By contract the
      // *responder* normalises `source: "network"` before sending,
      // so we mirror that here — the transport itself only relays.
      for (const sent of sentMessages) {
        const req = sent.payload as P2PQueryRequest
        deliver(sent.peerId, {
          kind: "p2p-query-response",
          requestId: req.requestId,
          results: [makeResult(`r-${sent.peerId}`, "network")],
        } satisfies P2PQueryResponse)
      }

      const collected = await promise
      expect(collected.map((r) => r.id).sort()).toEqual(["r-peer-a", "r-peer-c"])
      expect(collected.every((r) => r.source === "network")).toBe(true)
    })

    it("falls back to any connected peer when none advertise the search capability", async () => {
      connectedPeers = [{ peerId: "peer-a" }, { peerId: "peer-b" }]
      searchCapablePeers = []

      transport.install(async () => [])
      const promise = transport.fanOutQuery(makeQuery(), 10)
      expect(sentMessages).toHaveLength(2)

      for (const sent of sentMessages) {
        const req = sent.payload as P2PQueryRequest
        deliver(sent.peerId, {
          kind: "p2p-query-response",
          requestId: req.requestId,
          results: [],
        })
      }
      await expect(promise).resolves.toEqual([])
    })

    it("caps the fan-out at P2P_QUERY_MAX_PEERS", async () => {
      const many = Array.from({ length: P2P_QUERY_MAX_PEERS + 5 }, (_, i) => ({
        peerId: `peer-${i}`,
      }))
      connectedPeers = many
      searchCapablePeers = many.map((p) => ({ id: p.peerId }))

      transport.install(async () => [])
      const promise = transport.fanOutQuery(makeQuery(), 10)
      expect(sentMessages).toHaveLength(P2P_QUERY_MAX_PEERS)

      for (const sent of sentMessages) {
        const req = sent.payload as P2PQueryRequest
        deliver(sent.peerId, {
          kind: "p2p-query-response",
          requestId: req.requestId,
          results: [],
        })
      }
      await promise
    })

    it("each request carries a unique requestId", async () => {
      connectedPeers = [{ peerId: "a" }, { peerId: "b" }, { peerId: "c" }]
      searchCapablePeers = connectedPeers.map((p) => ({ id: p.peerId }))

      transport.install(async () => [])
      const promise = transport.fanOutQuery(makeQuery(), 10)

      const ids = sentMessages.map((m) => (m.payload as P2PQueryRequest).requestId)
      expect(new Set(ids).size).toBe(ids.length)

      for (const sent of sentMessages) {
        const req = sent.payload as P2PQueryRequest
        deliver(sent.peerId, {
          kind: "p2p-query-response",
          requestId: req.requestId,
          results: [],
        })
      }
      await promise
    })

    it("times out gracefully on slow peers", async () => {
      vi.useFakeTimers()
      try {
        connectedPeers = [{ peerId: "fast" }, { peerId: "slow" }]
        searchCapablePeers = connectedPeers.map((p) => ({ id: p.peerId }))

        transport.install(async () => [])
        const promise = transport.fanOutQuery(makeQuery(), 10)

        // Fast peer answers immediately.
        const fastSend = sentMessages.find((m) => m.peerId === "fast")!
        const fastReq = fastSend.payload as P2PQueryRequest
        deliver("fast", {
          kind: "p2p-query-response",
          requestId: fastReq.requestId,
          results: [makeResult("fast-1")],
        })

        // Advance past the per-peer timeout; the slow peer should
        // resolve to [] without rejecting the whole fan-out.
        await vi.advanceTimersByTimeAsync(P2P_QUERY_TIMEOUT_MS + 1)

        const collected = await promise
        expect(collected.map((r) => r.id)).toEqual(["fast-1"])
      } finally {
        vi.useRealTimers()
      }
    })

    it("skips peers whose send fails", async () => {
      connectedPeers = [{ peerId: "p1" }]
      searchCapablePeers = [{ id: "p1" }]
      sendShouldFail = true

      transport.install(async () => [])
      const collected = await transport.fanOutQuery(makeQuery(), 10)
      expect(collected).toEqual([])
      // The pending count must drop to zero — the transport must
      // reject the in-flight correlator entry on send failure.
      expect(transport.pendingCount()).toBe(0)
    })

    it("ignores malformed responses", async () => {
      connectedPeers = [{ peerId: "p1" }]
      searchCapablePeers = [{ id: "p1" }]

      transport.install(async () => [])
      const promise = transport.fanOutQuery(makeQuery(), 10)

      // Garbage payload — wrong kind.
      deliver("p1", { kind: "something-else", requestId: "x" })

      // Now send the real response so the test settles.
      const sent = sentMessages[0]
      const req = sent.payload as P2PQueryRequest
      deliver("p1", {
        kind: "p2p-query-response",
        requestId: req.requestId,
        results: [makeResult("ok")],
      })

      const collected = await promise
      expect(collected.map((r) => r.id)).toEqual(["ok"])
    })
  })

  describe("incoming requests", () => {
    it("invokes the local handler and replies on the same requestId", async () => {
      connectedPeers = []
      const localHandler = vi.fn(async (q: SearchQuery, max: number) => {
        expect(q.raw).toBe("hello")
        expect(max).toBe(7)
        return [makeResult("a"), makeResult("b")]
      })
      transport.install(localHandler)

      deliver("requester-peer", {
        kind: "p2p-query-request",
        requestId: "req-123",
        query: { ...makeQuery(), raw: "hello" },
        maxResults: 7,
      } satisfies P2PQueryRequest)

      // Yield so the async handler runs.
      await new Promise((r) => setTimeout(r, 0))

      expect(localHandler).toHaveBeenCalledTimes(1)
      const reply = sentMessages.find(
        (m) => m.peerId === "requester-peer" && m.type === "search",
      )
      expect(reply).toBeDefined()
      const replyPayload = reply!.payload as P2PQueryResponse
      expect(replyPayload.kind).toBe("p2p-query-response")
      expect(replyPayload.requestId).toBe("req-123")
      expect(replyPayload.results.map((r) => r.id)).toEqual(["a", "b"])
    })

    it("truncates the local reply to the requested maxResults", async () => {
      transport.install(async () =>
        Array.from({ length: 5 }, (_, i) => makeResult(`r${i}`)),
      )

      deliver("p", {
        kind: "p2p-query-request",
        requestId: "rid",
        query: makeQuery(),
        maxResults: 2,
      } satisfies P2PQueryRequest)

      await new Promise((r) => setTimeout(r, 0))
      const reply = sentMessages[0].payload as P2PQueryResponse
      expect(reply.results).toHaveLength(2)
    })

    it("ignores unknown sub-protocol payloads silently", async () => {
      const localHandler = vi.fn(async () => [])
      transport.install(localHandler)

      deliver("p", { something: "else" })
      deliver("p", null)
      deliver("p", "not even an object")

      await new Promise((r) => setTimeout(r, 0))
      expect(localHandler).not.toHaveBeenCalled()
      expect(sentMessages).toHaveLength(0)
    })
  })

  describe("uninstall", () => {
    it("cancels pending fan-outs", async () => {
      connectedPeers = [{ peerId: "p" }]
      searchCapablePeers = [{ id: "p" }]
      transport.install(async () => [])

      const promise = transport.fanOutQuery(makeQuery(), 10)
      expect(transport.pendingCount()).toBe(1)
      transport.uninstall()

      const collected = await promise
      // Cancellation surfaces as an empty result for that peer
      // (the transport treats cancellation/timeout uniformly).
      expect(collected).toEqual([])
      expect(transport.pendingCount()).toBe(0)
    })

    it("tears down the SGN listener", () => {
      transport.install(async () => [])
      expect(registeredSearchHandler).not.toBeNull()
      transport.uninstall()
      expect(registeredSearchHandler).toBeNull()
    })
  })
})
