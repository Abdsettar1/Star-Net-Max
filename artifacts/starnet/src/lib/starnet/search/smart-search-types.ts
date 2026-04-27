/**
 * Type contracts for the modern Smart Search Engine.
 *
 * NOTE: These types intentionally differ from the legacy `search/types.ts`
 * (which is the contract for the legacy `SmartSearch` in `engine.ts`).
 * The two stacks ship side-by-side; the public `lib/starnet/index.ts`
 * barrel re-exports the modern surface from `smart-search.ts`.
 */

export type SearchIntent =
  | "informational"
  | "navigational"
  | "social"
  | "commercial"
  | "transactional"
  | "generic"

export interface ExtractedEntity {
  type: "person" | "place" | "organization" | "topic" | "app" | "service"
  value: string
  confidence: number
}

export interface SearchQuery {
  raw: string
  cleaned: string
  intent: SearchIntent
  confidence: number
  entities: ExtractedEntity[]
  category: string
  keywords: string[]
}

export interface SearchResult {
  id: string
  title: string
  description: string
  url: string
  type: "app" | "content" | "person" | "service" | "web2"
  author?: {
    id: string
    name: string
    reputation: number
    flow: number
  }
  relevanceScore: number
  reputationScore: number
  flowScore: number
  finalScore: number
  source: "local" | "network" | "web2-gateway"
  metadata: Record<string, unknown>
  warnings?: string[]
  timestamp: number
}

export interface SearchOptions {
  searchLocal?: boolean
  searchNetwork?: boolean
  includeWeb2?: boolean
  maxResults?: number
  minReputationScore?: number
  minFlowScore?: number
  userValues?: Record<string, boolean>
  sortBy?: "relevance" | "reputation" | "flow" | "time"
}

export interface SearchResponse {
  results: SearchResult[]
  query: SearchQuery
  totalFound: number
  sources: {
    local: number
    network: number
    web2: number
  }
  processingTime: number
  privacyNote: string
}
