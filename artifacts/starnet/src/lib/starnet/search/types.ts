/**
 * Pure type contracts for the legacy search layer.
 *
 * NOTE: A second, more recent search implementation lives in
 * `search/smart-search.ts` with its own `SearchQuery` / `SearchResult`
 * shape. This file is the contract for the legacy stack used by
 * `components/starnet/search-panel.tsx` and `apps/registry.ts`.
 */

// ============================================
// INTENT
// ============================================

export type IntentType =
  | "informational"
  | "navigational"
  | "social"
  | "commercial"
  | "transactional"
  | "generic"

export interface ExtractedEntities {
  people: string[]
  places: string[]
  organizations: string[]
  topics: string[]
  actions: string[]
}

export interface Intent {
  query: string
  type: IntentType
  confidence: number
  entities: ExtractedEntities
  category: string
  keywords: string[]
}

export interface IntentPattern {
  keywords: string[]
  priority: number
}

// ============================================
// SEARCH RESULT
// ============================================

export interface SearchResult {
  id: string
  title: string
  description: string
  url: string
  source: "local" | "network" | "web2-gateway" | "app-store"
  type: "app" | "content" | "user" | "service"
  author?: {
    id: string
    name: string
    reputation: number
    flow: number
  }
  metadata: {
    category: string
    tags: string[]
    createdAt: number
    updatedAt: number
  }
  relevanceScore: number
  reputationScore: number
  flowScore: number
  finalScore: number
  trustScore: number
  warnings?: string[]
}

export interface SearchOptions {
  searchNetwork?: boolean
  includeWeb2?: boolean
  maxResults?: number
  minReputation?: number
  minFlow?: number
  category?: string
  userValues?: Record<string, boolean>
}

export interface SearchResponse {
  results: SearchResult[]
  intent: Intent
  sources: {
    local: number
    network: number
    web2: number
    apps: number
  }
  totalResults: number
  searchTime: number
  privacyNote: string
  timestamp: number
}

// ============================================
// VALUE ENGINE (SVP)
// ============================================

export type ViolationSeverity = "warning" | "moderate" | "critical"

export interface ContentViolation {
  type: string
  severity: ViolationSeverity
  message: string
  details?: string
}

export interface ContentAnalysisResult {
  isValid: boolean
  violations: ContentViolation[]
  score: number
  recommendations: string[]
  processedAt: number
}

// ============================================
// WEB2 BRIDGE
// ============================================

export interface SiteAnalysis {
  url: string
  threatLevel: number
  trackers: number
  ads: number
  malware: boolean
  phishing: boolean
  details: string[]
  safeToVisit: boolean
}

export interface Web2VisitResult {
  url: string
  blocked: {
    trackers: number
    ads: number
    scripts: number
  }
  warnings: string[]
  safeMode: boolean
  timestamp: number
}
