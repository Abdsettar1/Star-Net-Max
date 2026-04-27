/**
 * Bilingual lexical patterns used by the modern `SmartSearchEngine` for
 * intent classification and topic categorisation. Pure data — kept
 * separate so they can be tweaked without touching engine logic and so
 * tests can import them directly.
 */

import type { SearchIntent } from "./smart-search-types"

export const INTENT_PATTERNS: Record<
  SearchIntent,
  { keywords: string[]; priority: number }
> = {
  informational: {
    keywords: ["ما", "كيف", "لماذا", "شرح", "تعريف", "what", "how", "why", "explain", "definition"],
    priority: 0.7,
  },
  navigational: {
    keywords: ["تطبيق", "برنامج", "أداة", "خدمة", "موقع", "app", "tool", "service", "site"],
    priority: 0.8,
  },
  social: {
    keywords: ["شخص", "مستخدم", "مطور", "كاتب", "فريق", "person", "user", "developer", "author", "team"],
    priority: 0.6,
  },
  commercial: {
    keywords: ["سعر", "شراء", "بيع", "عرض", "تكلفة", "price", "buy", "sell", "offer", "cost"],
    priority: 0.5,
  },
  transactional: {
    keywords: ["تحميل", "تنزيل", "تثبيت", "فتح", "download", "install", "open", "get"],
    priority: 0.75,
  },
  generic: {
    keywords: [],
    priority: 0.3,
  },
}

export const CATEGORY_PATTERNS: Record<string, string[]> = {
  technology: ["برمجة", "كود", "تطبيق", "ويب", "programming", "code", "app", "web", "software"],
  health: ["صحة", "طب", "مرض", "علاج", "health", "medicine", "disease", "treatment"],
  education: ["تعليم", "دراسة", "كورس", "تدريب", "education", "study", "course", "training"],
  entertainment: ["فيلم", "موسيقى", "لعبة", "ترفيه", "movie", "music", "game", "entertainment"],
  communication: ["رسائل", "دردشة", "تواصل", "messages", "chat", "communication"],
  security: ["أمان", "حماية", "تشفير", "خصوصية", "security", "protection", "encryption", "privacy"],
  finance: ["مال", "تحويل", "دفع", "money", "transfer", "payment", "wallet"],
}

/** Bilingual stop-words filtered out of the keyword set. */
export const STOP_WORDS = new Set([
  "و",
  "في",
  "من",
  "على",
  "إلى",
  "the",
  "a",
  "an",
  "is",
  "are",
  "of",
  "to",
  "in",
])

/** A keyword must be longer than this to survive extraction. */
export const MIN_KEYWORD_LENGTH = 1
