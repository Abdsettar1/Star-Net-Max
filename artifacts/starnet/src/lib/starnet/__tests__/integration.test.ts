/**
 * Cross-engine integration tests.
 *
 * These tests deliberately exercise more than one engine at once so
 * we catch contract drift between core ↔ flow ↔ search ↔ values that
 * unit tests would miss. SGN / peer-discovery are mocked so the suite
 * never touches the network — the integration is real, the wire is
 * simulated.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/starnet/protocol/sgn-protocol", () => ({
  sgnProtocolEngine: {
    sendMessage: vi.fn(async () => ({ messageId: "m", status: "sent" as const })),
    onMessage: vi.fn(() => () => {}),
    getConnectedPeers: vi.fn(() => []),
    broadcast: vi.fn(),
  },
}))

vi.mock("@/lib/starnet/protocol/peer-discovery", () => ({
  peerDiscovery: {
    findPeersWithCapability: vi.fn(() => []),
    getKnownPeers: vi.fn(() => []),
  },
}))

import {
  liquidIdentity,
  flowEconomy,
  initializeStarNet,
} from "@/lib/starnet/core"
import { smartSearch } from "@/lib/starnet/search/smart-search"
import { valueEngine } from "@/lib/starnet/values/value-engine"

describe("integration: identity → flow → search", () => {
  beforeEach(() => {
    // Per-test cache reset so search results don't leak between cases.
    ;(smartSearch as unknown as { resultCache: Map<string, unknown> }).resultCache.clear()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it("creates an identity, grants genesis flow, and serves a local search", async () => {
    // 1. Identity creation
    const identity = await liquidIdentity.generate()
    expect(identity.id).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(identity.publicKey).toBeDefined()

    // 2. Boot the network for this identity (genesis flow grant runs here)
    await initializeStarNet(identity.id)

    // 3. The genesis grant must have left a positive balance
    const balance = flowEconomy.getBalance(identity.id)
    expect(balance).toBeGreaterThan(0)

    // 4. A search restricted to local-only must succeed and never throw.
    //    "تواصل" is a tag on the built-in messages app so the local
    //    index is guaranteed to surface at least one result.
    const response = await smartSearch.search("تواصل", {
      searchLocal: true,
      searchNetwork: false,
      includeWeb2: false,
      maxResults: 5,
    })

    expect(response).toBeDefined()
    expect(response.query.raw).toBe("تواصل")
    expect(response.privacyNote).toContain("StarNet")
    expect(response.sources.network).toBe(0)
    expect(response.sources.web2).toBe(0)
    expect(response.results.length).toBeGreaterThan(0)
    expect(response.results.every((r) => r.source === "local")).toBe(true)
  })

  it("flow-economy ledger grows append-only across grants", async () => {
    const identity = await liquidIdentity.generate()
    await initializeStarNet(identity.id)
    const txs1 = await flowEconomy.getTransactions(identity.id)
    const balance1 = flowEconomy.getBalance(identity.id)

    // A second initialize is by design NOT idempotent — it grants
    // again. The contract we care about is that the ledger is
    // append-only and the balance never goes backwards.
    await initializeStarNet(identity.id)
    const txs2 = await flowEconomy.getTransactions(identity.id)
    const balance2 = flowEconomy.getBalance(identity.id)

    expect(txs2.length).toBeGreaterThan(txs1.length)
    expect(balance2).toBeGreaterThanOrEqual(balance1)
    expect(txs2.slice(0, txs1.length)).toEqual(txs1)
  })

  it("value-engine analysis is consistent with smart-search filtering", async () => {
    // Pure value-engine contract check — guarantees the smart-search
    // pipeline has a working filter to call.
    const clean = await valueEngine.analyzeContent(
      "درس في القرآن الكريم وتعليم الأطفال",
    )
    const hasCriticalClean = clean.violations.some((v) => v.severity === "critical")
    expect(hasCriticalClean).toBe(false)

    const response = await smartSearch.search("تعليم", {
      searchLocal: true,
      searchNetwork: false,
      includeWeb2: false,
      maxResults: 5,
    })

    // Whatever survives ranking must also survive value filtering.
    for (const r of response.results) {
      const a = await valueEngine.analyzeContent(`${r.title} ${r.description}`)
      const hasCritical = a.violations.some((v) => v.severity === "critical")
      expect(hasCritical).toBe(false)
    }
  })

  it("cache returns the same response shape for identical queries", async () => {
    const opts = {
      searchLocal: true,
      searchNetwork: false,
      includeWeb2: false,
      maxResults: 3,
    }
    const first = await smartSearch.search("تواصل", opts)
    const second = await smartSearch.search("تواصل", opts)
    expect(second.results.map((r) => r.id)).toEqual(first.results.map((r) => r.id))
  })
})
