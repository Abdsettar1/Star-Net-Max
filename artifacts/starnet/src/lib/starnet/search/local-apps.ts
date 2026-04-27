/**
 * Static seed list of local StarNet apps surfaced by the legacy
 * `SmartSearch` engine. Returned by a factory so each `SmartSearch`
 * instance gets its own copy with fresh timestamps.
 */

import type { SearchResult } from "./types"

export function buildLocalApps(): SearchResult[] {
  const now = Date.now()
  const starnetCore = { id: "starnet", name: "StarNet Core", reputation: 100, flow: 50000 }
  const community = { id: "community", name: "مجتمع StarNet", reputation: 85, flow: 15000 }

  return [
    {
      id: "app-messaging",
      title: "مراسلة آمنة",
      description: "تطبيق مراسلة مشفر من طرف إلى طرف",
      url: "sgn://apps/secure-messaging",
      source: "local",
      type: "app",
      author: starnetCore,
      metadata: {
        category: "communication",
        tags: ["مراسلة", "تشفير", "خصوصية"],
        createdAt: now,
        updatedAt: now,
      },
      relevanceScore: 0,
      reputationScore: 1,
      flowScore: 1,
      finalScore: 0,
      trustScore: 1,
    },
    {
      id: "app-storage",
      title: "تخزين مشفر",
      description: "تخزين ملفات موزع ومشفر",
      url: "sgn://apps/encrypted-storage",
      source: "local",
      type: "app",
      author: starnetCore,
      metadata: {
        category: "storage",
        tags: ["تخزين", "ملفات", "تشفير"],
        createdAt: now,
        updatedAt: now,
      },
      relevanceScore: 0,
      reputationScore: 1,
      flowScore: 1,
      finalScore: 0,
      trustScore: 1,
    },
    {
      id: "app-blog",
      title: "مدونة لامركزية",
      description: "منصة تدوين بدون رقابة مركزية",
      url: "sgn://apps/decentralized-blog",
      source: "local",
      type: "app",
      author: community,
      metadata: {
        category: "content",
        tags: ["مدونة", "كتابة", "محتوى"],
        createdAt: now,
        updatedAt: now,
      },
      relevanceScore: 0,
      reputationScore: 0.85,
      flowScore: 0.3,
      finalScore: 0,
      trustScore: 0.9,
    },
    {
      id: "app-wallet",
      title: "محفظة التدفق",
      description: "إدارة رصيد التدفق والتحويلات",
      url: "sgn://apps/flow-wallet",
      source: "local",
      type: "app",
      author: starnetCore,
      metadata: {
        category: "finance",
        tags: ["محفظة", "تدفق", "تحويل"],
        createdAt: now,
        updatedAt: now,
      },
      relevanceScore: 0,
      reputationScore: 1,
      flowScore: 1,
      finalScore: 0,
      trustScore: 1,
    },
    {
      id: "app-governance",
      title: "حوكمة الشبكة",
      description: "المشاركة في قرارات الشبكة والتصويت",
      url: "sgn://apps/governance",
      source: "local",
      type: "app",
      author: starnetCore,
      metadata: {
        category: "governance",
        tags: ["حوكمة", "تصويت", "قرارات"],
        createdAt: now,
        updatedAt: now,
      },
      relevanceScore: 0,
      reputationScore: 1,
      flowScore: 1,
      finalScore: 0,
      trustScore: 1,
    },
  ]
}
