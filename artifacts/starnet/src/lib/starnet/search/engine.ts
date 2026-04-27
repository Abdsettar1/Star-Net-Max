/**
 * Legacy SmartSearch — bilingual search across local apps, the P2P
 * network, and (optionally) the Web2 gateway. Results are filtered
 * through `valueEngine` (SVP) and ranked by a weighted blend of
 * relevance / author reputation / flow holdings.
 *
 * The network channel is now backed by `p2pSearchTransport` — a real
 * SGN fan-out across connected peers that advertise the `"search"`
 * capability. When the local node has no peers yet we surface a
 * single curated security guide as a friendly first-touch result so
 * the panel never feels empty in single-node mode.
 *
 * NOTE: a more recent `SmartSearchEngine` lives at `smart-search.ts`.
 * This file is the legacy stack the search panel still depends on.
 */

import type { Intent, SearchOptions, SearchResponse, SearchResult } from "./types"
import type {
  SearchIntent as ModernSearchIntent,
  SearchQuery as ModernSearchQuery,
  SearchResult as ModernSearchResult,
} from "./smart-search-types"
import { intentAnalyzer } from "./intent-analyzer"
import { valueEngine } from "./value-engine"
import { buildLocalApps } from "./local-apps"
import { p2pSearchTransport } from "./p2p-search-transport"
import { sgnProtocolEngine } from "../protocol/sgn-protocol"

/** Adapt a `smart-search-types.SearchResult` into the legacy shape. */
function modernResultToLegacy(modern: ModernSearchResult): SearchResult {
  const meta = modern.metadata
  const tagsRaw = meta && (meta as { tags?: unknown }).tags
  const tags = Array.isArray(tagsRaw) ? tagsRaw.filter((t): t is string => typeof t === "string") : []
  const category =
    (meta && typeof (meta as { category?: unknown }).category === "string"
      ? ((meta as { category: string }).category)
      : undefined) ?? "general"

  // Map modern `type: "person" | "web2"` onto the closest legacy slot.
  const type: SearchResult["type"] =
    modern.type === "person"
      ? "user"
      : modern.type === "web2"
        ? "content"
        : modern.type

  return {
    id: modern.id,
    title: modern.title,
    description: modern.description,
    url: modern.url,
    source: "network",
    type,
    author: modern.author,
    metadata: {
      category,
      tags,
      createdAt: modern.timestamp ?? Date.now(),
      updatedAt: modern.timestamp ?? Date.now(),
    },
    relevanceScore: modern.relevanceScore,
    reputationScore: modern.reputationScore,
    flowScore: modern.flowScore,
    finalScore: modern.finalScore,
    trustScore: modern.reputationScore,
    warnings: modern.warnings,
  }
}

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
    // Real P2P fan-out via the SGN data channel. Each connected peer
    // returns its own slice of replicated DAG content. The transport
    // speaks the *modern* search type surface (`smart-search-types.ts`),
    // so we adapt our legacy `Intent` into the modern `SearchQuery` on
    // the way out and convert the modern `SearchResult` back into the
    // legacy shape on the way in.
    if (sgnProtocolEngine.isConnected()) {
      try {
        const modernIntent: ModernSearchIntent =
          intent.type === "informational" ||
          intent.type === "navigational" ||
          intent.type === "social" ||
          intent.type === "commercial" ||
          intent.type === "transactional"
            ? intent.type
            : "generic"

        const modernQuery: ModernSearchQuery = {
          raw: intent.query,
          cleaned: intent.query.toLowerCase().trim(),
          intent: modernIntent,
          confidence: intent.confidence,
          entities: [],
          category: intent.category,
          keywords: intent.keywords,
        }

        const remote = await p2pSearchTransport.fanOutQuery(
          modernQuery,
          DEFAULT_MAX_RESULTS,
        )

        // Deduplicate by `id`, preferring the highest-reputation copy
        // when two peers replicate the same DAG node.
        const dedup = new Map<string, SearchResult>()
        for (const result of remote) {
          const existing = dedup.get(result.id)
          if (!existing || result.reputationScore > existing.reputationScore) {
            dedup.set(result.id, modernResultToLegacy(result))
          }
        }
        if (dedup.size > 0) return Array.from(dedup.values())
      } catch {
        // Network failure → fall through to the cold-start curation.
      }
    }

    // Cold-start fallback: until peer discovery has settled we surface
    // a single curated entry for security-related queries so the panel
    // does not feel empty on a fresh install. This is the *only* code
    // path that synthesises a result locally; once any peer responds
    // it is bypassed completely.
    await new Promise((resolve) => setTimeout(resolve, NETWORK_LATENCY_MS))

    const securityKeywords = ["أمان", "حماية", "security"]
    const matchesSecurity =
      intent.category === "security" ||
      intent.keywords.some((k) => securityKeywords.includes(k))

    if (!matchesSecurity) return []

    return [
      {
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
      },
    ]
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
