/**
 * Built-in StarNet apps shipped with the registry.
 *
 * Manifests are returned by a factory so each `AppRegistry` instance gets
 * its own copy with fresh `createdAt` / `updatedAt` timestamps and no
 * accidental cross-instance mutation of the shared array.
 */

import type { AppManifest } from "./types"

export function buildDefaultApps(): AppManifest[] {
  const now = Date.now()
  const core = { id: "starnet-core", name: "StarNet Core Team", publicKey: "" }
  const community = { id: "community", name: "مجتمع StarNet", publicKey: "" }

  return [
    {
      id: "secure-messaging",
      name: "مراسلة آمنة",
      version: "1.0.0",
      description: "تطبيق مراسلة مشفر من طرف إلى طرف مع دعم المجموعات",
      author: core,
      permissions: ["crypto", "storage", "network", "notifications"],
      category: "communication",
      tags: ["مراسلة", "تشفير", "خصوصية", "مجموعات"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "encrypted-storage",
      name: "تخزين مشفر",
      version: "1.0.0",
      description: "تخزين ملفات موزع ومشفر على شبكة StarNet",
      author: core,
      permissions: ["crypto", "storage"],
      category: "storage",
      tags: ["تخزين", "ملفات", "تشفير", "سحابة"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "flow-wallet",
      name: "محفظة التدفق",
      version: "1.0.0",
      description: "إدارة رصيد التدفق والتحويلات بين المستخدمين",
      author: core,
      permissions: ["crypto", "flow", "storage"],
      category: "finance",
      tags: ["محفظة", "تدفق", "تحويل", "مال"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "governance-hub",
      name: "مركز الحوكمة",
      version: "1.0.0",
      description: "المشاركة في قرارات الشبكة والتصويت على المقترحات",
      author: core,
      permissions: ["identity", "flow", "network"],
      category: "governance",
      tags: ["حوكمة", "تصويت", "قرارات", "مجتمع"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "decentralized-blog",
      name: "مدونة لامركزية",
      version: "1.0.0",
      description: "منصة تدوين بدون رقابة مركزية مع دعم التشفير",
      author: community,
      permissions: ["storage", "network", "identity"],
      category: "content",
      tags: ["مدونة", "كتابة", "محتوى", "نشر"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "identity-manager",
      name: "مدير الهويات",
      version: "1.0.0",
      description: "إدارة الهويات الفرعية والتحكم في الخصوصية",
      author: core,
      permissions: ["identity", "crypto", "storage"],
      category: "security",
      tags: ["هوية", "خصوصية", "أمان", "إدارة"],
      signature: "",
      createdAt: now,
      updatedAt: now,
    },
  ]
}
