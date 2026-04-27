/**
 * IntentAnalyzer — classifies a free-text query into one of six
 * `IntentType` buckets, picks a topical category, and extracts the
 * salient keywords with stop-words filtered out.
 *
 * Patterns are bilingual (Arabic + English). Detection is purely
 * lexical — no ML model is loaded — which keeps the layer cheap and
 * deterministic for tests.
 */

import type {
  ExtractedEntities,
  Intent,
  IntentPattern,
  IntentType,
} from "./types"

const CONFIDENCE_BOOST = 0.3
const STOP_WORDS = new Set([
  "و",
  "في",
  "من",
  "على",
  "إلى",
  "عن",
  "the",
  "a",
  "an",
  "is",
  "are",
  "of",
  "to",
  "in",
])

const MIN_KEYWORD_LENGTH = 3

export class IntentAnalyzer {
  private intentPatterns: Record<IntentType, IntentPattern> = {
    informational: {
      keywords: ["ما", "كيف", "لماذا", "شرح", "تعريف", "معنى", "what", "how", "why", "explain", "define"],
      priority: 0.7,
    },
    navigational: {
      keywords: ["تطبيق", "برنامج", "أداة", "خدمة", "موقع", "app", "tool", "service", "site", "website"],
      priority: 0.8,
    },
    social: {
      keywords: ["شخص", "مستخدم", "مطور", "كاتب", "فريق", "person", "user", "developer", "team"],
      priority: 0.6,
    },
    commercial: {
      keywords: ["سعر", "شراء", "بيع", "عرض", "تكلفة", "price", "buy", "sell", "cost", "offer"],
      priority: 0.5,
    },
    transactional: {
      keywords: ["إرسال", "تحويل", "دفع", "استلام", "send", "transfer", "pay", "receive"],
      priority: 0.9,
    },
    generic: { keywords: [], priority: 0.1 },
  }

  private categories: Record<string, string[]> = {
    technology: ["برمجة", "كود", "تطبيق", "ويب", "تشفير", "programming", "code", "app", "web", "crypto"],
    health: ["صحة", "طب", "مرض", "علاج", "دواء", "health", "medicine", "disease", "treatment"],
    education: ["تعليم", "دراسة", "كورس", "تدريب", "تعلم", "education", "study", "course", "learn"],
    entertainment: ["فيلم", "موسيقى", "لعبة", "ترفيه", "movie", "music", "game", "entertainment"],
    finance: ["مال", "استثمار", "بنك", "تداول", "money", "investment", "bank", "trading"],
    security: ["أمان", "حماية", "خصوصية", "تشفير", "security", "protection", "privacy", "encryption"],
  }

  analyzeQuery(query: string): Intent {
    const cleaned = query.toLowerCase().trim()
    const words = cleaned.split(/\s+/)

    let intentType: IntentType = "generic"
    let confidence = 0

    for (const [type, pattern] of Object.entries(this.intentPatterns) as [
      IntentType,
      IntentPattern,
    ][]) {
      let matches = 0
      for (const keyword of pattern.keywords) {
        if (cleaned.includes(keyword)) matches++
      }

      if (pattern.keywords.length > 0) {
        const score = (matches / pattern.keywords.length) * pattern.priority
        if (score > confidence) {
          confidence = score
          intentType = type
        }
      }
    }

    return {
      query: cleaned,
      type: intentType,
      confidence: Math.min(confidence + CONFIDENCE_BOOST, 1),
      entities: this.extractEntities(cleaned),
      category: this.categorizeQuery(cleaned),
      keywords: this.extractKeywords(words),
    }
  }

  private extractEntities(query: string): ExtractedEntities {
    const entities: ExtractedEntities = {
      people: [],
      places: [],
      organizations: [],
      topics: [],
      actions: [],
    }

    for (const [category, keywords] of Object.entries(this.categories)) {
      for (const keyword of keywords) {
        if (query.includes(keyword)) {
          entities.topics.push(category)
          break
        }
      }
    }

    return entities
  }

  private categorizeQuery(query: string): string {
    for (const [category, keywords] of Object.entries(this.categories)) {
      for (const keyword of keywords) {
        if (query.includes(keyword)) return category
      }
    }
    return "general"
  }

  private extractKeywords(words: string[]): string[] {
    return words.filter(
      (word) => word.length > MIN_KEYWORD_LENGTH - 1 && !STOP_WORDS.has(word),
    )
  }
}

/** Process-wide singleton (legacy). */
export const intentAnalyzer = new IntentAnalyzer()
