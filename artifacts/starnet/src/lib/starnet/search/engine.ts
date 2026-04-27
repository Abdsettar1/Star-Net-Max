/**
 * Legacy SmartSearch — bilingual search across local apps, the P2P
 * network, and (optionally) the Web2 gateway. Results are filtered
 * through `valueEngine` (SVP) and ranked by a weighted blend of
 * relevance / author reputation / flow holdings.
 *
 * Network and Web2 sources are currently mocked with deterministic
 * latencies; replace with real DAG/peer queries in production.
 *
 * NOTE: a more recent `SmartSearchEngine` lives at `smart-search.ts`.
 * This file is the legacy stack the search panel still depends on.
 */

import type { Intent, SearchOptions, SearchResponse, SearchResult } from "./types"
import { intentAnalyzer } from "./intent-analyzer"
import { valueEngine } from "./value-engine"
import { buildLocalApps } from "./local-apps"

const RELEVANCE_THRESHOLD = 0.1
const DEFAULT_MAX_RESULTS = 20

const RANK_WEIGHTS = {
  relevanceWeight: 0.4,
  reputationWeight: 0.3,
  flowWeight: 0.3,
} as const

const NETWORK_LATENCY_MS = 100
const WEB2_LATENCY_MS = 150

const MAX_FLOW_NORMALIZER = 50_000
const MAX_REPUTATION = 100

const PRIVACY_NOTE = "بحثك لم يُسجّل ولم يُتتبع - StarNet يحمي خصوصيتك"

export class SmartSearch {
  private localApps: SearchResult[] = buildLocalApps()

  async search(query: string, options: SearchOptions = {}): Promise<SearchResponse> {
    const startTime = Date.now()
    const intent = intentAnalyzer.analyzeQuery(query)

    const [localResults, networkResults, web2Results] = await Promise.all([
      this.searchLocalApps(intent),
      options.searchNetwork !== false ? this.searchNetwork(intent) : [],
      options.includeWeb2 ? this.searchWeb2Gateway(intent) : [],
    ])

    let allResults = [...localResults, ...networkResults, ...web2Results]

    allResults = this.rankResults(allResults)
    allResults = await valueEngine.filterResults(allResults)

    if (options.minReputation) {
      allResults = allResults.filter(
        (r) => (r.author?.reputation || 0) >= options.minReputation!,
      )
    }
    if (options.minFlow) {
      allResults = allResults.filter(
        (r) => (r.author?.flow || 0) >= options.minFlow!,
      )
    }
    if (options.category) {
      allResults = allResults.filter(
        (r) => r.metadata.category === options.category,
      )
    }

    const maxResults = options.maxResults || DEFAULT_MAX_RESULTS
    const finalResults = allResults.slice(0, maxResults)

    return {
      results: finalResults,
      intent,
      sources: {
        local: localResults.length,
        network: networkResults.length,
        web2: web2Results.length,
        apps: localResults.filter((r) => r.type === "app").length,
      },
      totalResults: allResults.length,
      searchTime: Date.now() - startTime,
      privacyNote: PRIVACY_NOTE,
      timestamp: Date.now(),
    }
  }

  private async searchLocalApps(intent: Intent): Promise<SearchResult[]> {
    const results: SearchResult[] = []
    for (const app of this.localApps) {
      const relevance = this.calculateRelevance(intent, app)
      if (relevance > RELEVANCE_THRESHOLD) {
        results.push({ ...app, relevanceScore: relevance })
      }
    }
    return results
  }

  private async searchNetwork(intent: Intent): Promise<SearchResult[]> {
    // TODO(production): replace with a real P2P query against
    // distributedDAG / peerDiscovery. The mocked latency keeps the
    // call shape and timing realistic for the UI.
    await new Promise((resolve) => setTimeout(resolve, NETWORK_LATENCY_MS))

    const networkResults: SearchResult[] = []
    const securityKeywords = ["أمان", "حماية", "security"]
    const matchesSecurity =
      intent.category === "security" ||
      intent.keywords.some((k) => securityKeywords.includes(k))

    if (matchesSecurity) {
      networkResults.push({
        id: `net-${Date.now()}-1`,
        title: "دليل الأمان الشامل",
        description: "كيف تحمي نفسك في الفضاء الرقمي",
        url: "sgn://content/security-guide",
        source: "network",
        type: "content",
        author: {
          id: "security-expert",
          name: "خبير أمني",
          reputation: 92,
          flow: 8500,
        },
        metadata: {
          category: "security",
          tags: ["أمان", "دليل", "حماية"],
          createdAt: Date.now() - 86_400_000,
          updatedAt: Date.now(),
        },
        relevanceScore: 0.85,
        reputationScore: 0.92,
        flowScore: 0.17,
        finalScore: 0,
        trustScore: 0.95,
      })
    }

    return networkResults
  }

  private async searchWeb2Gateway(intent: Intent): Promise<SearchResult[]> {
    // TODO(production): proxy through the Web2 gateway and run results
    // through the threat analyser before surfacing them.
    await new Promise((resolve) => setTimeout(resolve, WEB2_LATENCY_MS))

    return [
      {
        id: `web2-${Date.now()}`,
        title: `نتائج الويب التقليدي: ${intent.query}`,
        description: "نتائج من الويب التقليدي - تم تصفيتها وحمايتك",
        url: `https://search.starnet.local/?q=${encodeURIComponent(intent.query)}`,
        source: "web2-gateway",
        type: "content",
        metadata: {
          category: "web2",
          tags: ["ويب تقليدي"],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        relevanceScore: 0.5,
        reputationScore: 0.5,
        flowScore: 0,
        finalScore: 0.3,
        trustScore: 0.5,
        warnings: ["هذا محتوى من الويب التقليدي - كن حذراً"],
      },
    ]
  }

  private calculateRelevance(intent: Intent, result: SearchResult): number {
    let score = 0
    const resultText = (
      `${result.title} ${result.description} ${result.metadata.tags.join(" ")}`
    ).toLowerCase()

    for (const keyword of intent.keywords) {
      if (resultText.includes(keyword.toLowerCase())) score += 0.2
    }

    if (result.metadata.category === intent.category) score += 0.3

    if (intent.type === "navigational" && result.type === "app") score += 0.2
    if (intent.type === "informational" && result.type === "content") score += 0.2

    return Math.min(score, 1)
  }

  private rankResults(results: SearchResult[]): SearchResult[] {
    const { relevanceWeight, reputationWeight, flowWeight } = RANK_WEIGHTS

    return results
      .map((result) => {
        const normalizedFlow = Math.min(
          (result.author?.flow || 0) / MAX_FLOW_NORMALIZER,
          1,
        )
        const normalizedReputation =
          (result.author?.reputation || 50) / MAX_REPUTATION

        result.finalScore =
          result.relevanceScore * relevanceWeight +
          normalizedReputation * reputationWeight +
          normalizedFlow * flowWeight

        return result
      })
      .sort((a, b) => b.finalScore - a.finalScore)
  }
}

/** Process-wide singleton (legacy). */
export const smartSearch = new SmartSearch()

/** Convenience facade. */
export const search = {
  performSearch: (query: string, options?: SearchOptions) =>
    smartSearch.search(query, options),
}
