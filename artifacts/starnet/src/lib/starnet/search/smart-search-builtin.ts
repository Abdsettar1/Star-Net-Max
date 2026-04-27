/**
 * Built-in StarNet apps surfaced by the modern `SmartSearchEngine`.
 * Returned by a factory so each call gets fresh `Date.now()` timestamps.
 */

import type { SearchResult } from "./smart-search-types"

export type BuiltInApp = Omit<
  SearchResult,
  "relevanceScore" | "finalScore" | "source"
>

export function getBuiltInApps(): BuiltInApp[] {
  const now = Date.now()
  const starnet = { id: "starnet", name: "StarNet", reputation: 100, flow: 10000 }

  return [
    {
      id: "builtin-messages",
      title: "الرسائل المشفرة",
      description: "تواصل آمن P2P مع تشفير من طرف لطرف",
      url: "sgn://messages",
      type: "app",
      author: starnet,
      reputationScore: 1,
      flowScore: 1,
      metadata: {
        users: 5420,
        rating: 4.9,
        tags: ["messages", "chat", "رسائل", "دردشة", "تواصل"],
      },
      timestamp: now,
    },
    {
      id: "builtin-privacy",
      title: "مدير الخصوصية",
      description: "تحكم كامل في بياناتك وهويتك",
      url: "sgn://privacy",
      type: "app",
      author: starnet,
      reputationScore: 1,
      flowScore: 1,
      metadata: {
        users: 2340,
        rating: 4.7,
        tags: ["privacy", "خصوصية", "أمان", "بيانات"],
      },
      timestamp: now,
    },
    {
      id: "builtin-browser",
      title: "متصفح آمن",
      description: "تصفح الويب التقليدي بأمان وخصوصية",
      url: "sgn://browser",
      type: "app",
      author: starnet,
      reputationScore: 1,
      flowScore: 1,
      metadata: {
        users: 4120,
        rating: 4.6,
        tags: ["browser", "متصفح", "ويب", "تصفح"],
      },
      timestamp: now,
    },
    {
      id: "builtin-wallet",
      title: "محفظة التدفق",
      description: "إدارة رصيد التدفق والمعاملات",
      url: "sgn://wallet",
      type: "app",
      author: starnet,
      reputationScore: 1,
      flowScore: 1,
      metadata: {
        users: 8900,
        rating: 4.8,
        tags: ["wallet", "محفظة", "تدفق", "flow"],
      },
      timestamp: now,
    },
  ]
}
