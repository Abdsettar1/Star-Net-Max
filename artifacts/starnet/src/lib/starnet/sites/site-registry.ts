/**
 * Site Registry — the public API used by the UI for publishing, updating,
 * deleting, listing, searching, and resolving sites. All persistence flows
 * through the DAG; all monetary side-effects flow through FlowEconomy; all
 * content compliance flows through ValueEngine.
 */

import { distributedDAG } from "../storage/distributed-dag"
import { sgnProtocolEngine } from "../protocol/sgn-protocol"
import { valueEngine } from "../values/value-engine"
import { flowEconomy } from "../core"
import {
  SITE_META_PREFIX,
  SITE_VISIT_PREFIX,
  SITE_DONATION_PREFIX,
  makeSiteNameIndexKey,
  storeSiteBundle,
  retrieveSiteBundle,
} from "./site-storage"
import { extractZip } from "./zip-handler"
import {
  type SiteMetadata,
  type RegisterSiteInput,
  type RegisterSiteResult,
  type SiteValueTag,
  type SiteVisitRecord,
  type SiteDonationRecord,
  type SiteStats,
  MAX_SITE_BYTES,
  VISIT_FLOW_REWARD,
  MAX_FLOW_PER_DAY,
  buildSiteId,
  buildSgnUrl,
  shortenIdentity,
  validateSiteName,
} from "./types"

export type { SiteMetadata, SiteStats } from "./types"

type DAGEnvelope<T> = { data?: T } | T

function unwrap<T>(node: unknown): T | null {
  if (!node) return null
  const env = node as DAGEnvelope<T>
  if (env && typeof env === "object" && "data" in env && (env as { data?: T }).data !== undefined) {
    return (env as { data: T }).data
  }
  return env as T
}

async function readMeta(siteId: string): Promise<SiteMetadata | null> {
  const node = await distributedDAG.get(`${SITE_META_PREFIX}${siteId}`)
  return unwrap<SiteMetadata>(node)
}

async function writeMeta(meta: SiteMetadata): Promise<void> {
  await distributedDAG.put(`${SITE_META_PREFIX}${meta.siteId}`, meta)
  await distributedDAG.put(makeSiteNameIndexKey(meta.ownerShort, meta.name), { siteId: meta.siteId })
}

async function announceSite(meta: SiteMetadata, kind: "publish" | "update" | "delete"): Promise<void> {
  try {
    await sgnProtocolEngine.broadcast("data", {
      kind: `site.${kind}`,
      siteId: meta.siteId,
      name: meta.name,
      ownerId: meta.ownerId,
      version: meta.version,
      at: Date.now(),
    })
  } catch {
    // soft-fail — broadcast is best-effort
  }
}

export async function isSiteNameAvailable(ownerId: string, name: string): Promise<boolean> {
  const ownerShort = shortenIdentity(ownerId)
  const idx = await distributedDAG.get(makeSiteNameIndexKey(ownerShort, name))
  return idx === undefined || idx === null
}

export async function registerSite(input: RegisterSiteInput): Promise<RegisterSiteResult> {
  const nameCheck = validateSiteName(input.name)
  if (!nameCheck.ok) return { ok: false, error: nameCheck.error }

  const blob = input.zipFile
  if (blob.size === 0) return { ok: false, error: "الملف فارغ" }
  if (blob.size > MAX_SITE_BYTES) {
    return { ok: false, error: `الحجم يتجاوز الحد المسموح (${(MAX_SITE_BYTES / 1024 / 1024).toFixed(0)} ميجابايت)` }
  }

  const ownerShort = shortenIdentity(input.ownerId)
  const siteId = buildSiteId(input.ownerId, input.name)

  const existing = await readMeta(siteId)
  if (existing) return { ok: false, error: "هذا الاسم محجوز لديك بالفعل — استخدم زر التحديث بدلاً من النشر" }

  let extracted: Awaited<ReturnType<typeof extractZip>>
  try {
    extracted = await extractZip(blob)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "فشل فك الضغط" }
  }

  // Value compliance — analyze the textual surface area of the site
  const analysis = await valueEngine.analyzeContent(extracted.textCorpus.slice(0, 200_000))
  if (!analysis.isValid) {
    const violationDetails = analysis.violations.map((v) => `${v.type}: ${v.message}`)
    return {
      ok: false,
      error: "محتوى الموقع ينتهك إحدى قيم StarNet — يُرجى مراجعته قبل النشر",
      violationDetails,
    }
  }

  const { zipHash, bytes } = await storeSiteBundle(siteId, 1, blob)

  const meta: SiteMetadata = {
    siteId,
    name: input.name.toLowerCase(),
    ownerId: input.ownerId,
    ownerShort,
    ownerAlias: input.ownerAlias,
    description: input.description.slice(0, 280),
    keywords: input.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 16),
    valueTags: input.valueTags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    version: 1,
    zipHash,
    totalSizeBytes: bytes,
    fileCount: extracted.files.files.size,
    totalVisits: 0,
    totalFlowEarned: 0,
    isActive: true,
  }

  await writeMeta(meta)
  await announceSite(meta, "publish")

  return { ok: true, siteId, sgnUrl: buildSgnUrl(meta), metadata: meta }
}

export async function updateSite(
  siteId: string,
  newZip: Blob,
  patch?: Partial<Pick<SiteMetadata, "description" | "keywords" | "valueTags">>,
): Promise<RegisterSiteResult> {
  const meta = await readMeta(siteId)
  if (!meta) return { ok: false, error: "الموقع غير موجود" }
  if (newZip.size > MAX_SITE_BYTES) return { ok: false, error: "الحجم يتجاوز الحد المسموح" }

  let extracted: Awaited<ReturnType<typeof extractZip>>
  try {
    extracted = await extractZip(newZip)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "فشل فك الضغط" }
  }
  const analysis = await valueEngine.analyzeContent(extracted.textCorpus.slice(0, 200_000))
  if (!analysis.isValid) {
    return {
      ok: false,
      error: "النسخة الجديدة تنتهك قيم StarNet",
      violationDetails: analysis.violations.map((v) => `${v.type}: ${v.message}`),
    }
  }

  const newVersion = meta.version + 1
  const { zipHash, bytes } = await storeSiteBundle(siteId, newVersion, newZip)

  const updated: SiteMetadata = {
    ...meta,
    ...patch,
    updatedAt: Date.now(),
    version: newVersion,
    zipHash,
    totalSizeBytes: bytes,
    fileCount: extracted.files.files.size,
  }
  await writeMeta(updated)
  await announceSite(updated, "update")
  return { ok: true, siteId, sgnUrl: buildSgnUrl(updated), metadata: updated }
}

export async function deleteSite(siteId: string, requesterId: string): Promise<{ ok: boolean; error?: string }> {
  const meta = await readMeta(siteId)
  if (!meta) return { ok: false, error: "الموقع غير موجود" }
  if (meta.ownerId !== requesterId) return { ok: false, error: "لا تملك صلاحية حذف هذا الموقع" }
  const updated = { ...meta, isActive: false, updatedAt: Date.now() }
  await writeMeta(updated)
  await announceSite(updated, "delete")
  return { ok: true }
}

export async function getSiteInfo(siteId: string): Promise<SiteMetadata | null> {
  const meta = await readMeta(siteId)
  return meta && meta.isActive ? meta : null
}

export async function listAllSites(): Promise<SiteMetadata[]> {
  const nodes = await distributedDAG.query(SITE_META_PREFIX)
  return nodes
    .map((n) => unwrap<SiteMetadata>(n))
    .filter((m): m is SiteMetadata => !!m && m.isActive)
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function listSitesByOwner(ownerId: string): Promise<SiteMetadata[]> {
  const all = await distributedDAG.query(SITE_META_PREFIX)
  return all
    .map((n) => unwrap<SiteMetadata>(n))
    .filter((m): m is SiteMetadata => !!m && m.ownerId === ownerId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export interface SiteSearchFilters {
  valueTags?: SiteValueTag[]
  ownerId?: string
}

export async function searchSites(query: string, filters: SiteSearchFilters = {}): Promise<SiteMetadata[]> {
  const q = query.trim().toLowerCase()
  const all = await listAllSites()
  return all.filter((s) => {
    if (filters.ownerId && s.ownerId !== filters.ownerId) return false
    if (filters.valueTags?.length && !filters.valueTags.every((t) => s.valueTags.includes(t))) return false
    if (!q) return true
    return (
      s.name.includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.keywords.some((k) => k.includes(q)) ||
      (s.ownerAlias?.toLowerCase().includes(q) ?? false)
    )
  })
}

// ─── Visits & rewards ──────────────────────────────────────────────────────

async function visitsToday(siteId: string): Promise<{ count: number; flowToday: number }> {
  const records = (await distributedDAG.query(`${SITE_VISIT_PREFIX}${siteId}:`)) as unknown[]
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  let count = 0
  let flowToday = 0
  for (const node of records) {
    const v = unwrap<SiteVisitRecord>(node)
    if (v && v.at >= cutoff) {
      count++
      flowToday += v.flowGranted
    }
  }
  return { count, flowToday }
}

export async function recordVisit(siteId: string, viewerId: string, path: string): Promise<number> {
  const meta = await readMeta(siteId)
  if (!meta || !meta.isActive) return 0

  const { flowToday } = await visitsToday(siteId)
  const remainingDailyCap = Math.max(0, MAX_FLOW_PER_DAY - flowToday)
  const grantAmount = Math.min(VISIT_FLOW_REWARD, remainingDailyCap)

  if (grantAmount > 0) {
    try {
      // Visits reward the OWNER from the network reserve; the viewer pays nothing.
      await flowEconomy.grant(meta.ownerId, "site_visit_reward")
      await writeMeta({
        ...meta,
        totalVisits: meta.totalVisits + 1,
        totalFlowEarned: meta.totalFlowEarned + grantAmount,
      })
    } catch {
      /* grant may fail if reason isn't recognized — soft fail */
    }
  } else {
    await writeMeta({ ...meta, totalVisits: meta.totalVisits + 1 })
  }

  const record: SiteVisitRecord = {
    siteId,
    visitorIdShort: shortenIdentity(viewerId),
    path,
    at: Date.now(),
    flowGranted: grantAmount,
  }
  await distributedDAG.put(`${SITE_VISIT_PREFIX}${siteId}:${record.at}:${record.visitorIdShort}`, record)
  return grantAmount
}

export async function donateToSite(siteId: string, donorId: string, amount: number): Promise<{
  ok: boolean
  error?: string
  txId?: string
}> {
  if (amount <= 0) return { ok: false, error: "المبلغ يجب أن يكون أكبر من صفر" }
  const meta = await readMeta(siteId)
  if (!meta || !meta.isActive) return { ok: false, error: "الموقع غير موجود" }
  if (meta.ownerId === donorId) return { ok: false, error: "لا يمكنك التبرع لموقعك" }

  try {
    const tx = await flowEconomy.transfer(donorId, meta.ownerId, amount, `donate:${siteId}`)
    const record: SiteDonationRecord = {
      siteId,
      donorId,
      ownerId: meta.ownerId,
      amount,
      at: Date.now(),
      txId: tx.id,
    }
    await distributedDAG.put(`${SITE_DONATION_PREFIX}${siteId}:${record.at}`, record)
    await writeMeta({ ...meta, totalFlowEarned: meta.totalFlowEarned + amount })
    return { ok: true, txId: tx.id }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "فشل التحويل" }
  }
}

export async function getSiteStats(siteId: string): Promise<SiteStats> {
  const meta = await readMeta(siteId)
  const records = (await distributedDAG.query(`${SITE_VISIT_PREFIX}${siteId}:`)) as unknown[]
  const donations = (await distributedDAG.query(`${SITE_DONATION_PREFIX}${siteId}:`)) as unknown[]
  const cutoff = Date.now() - 24 * 60 * 60 * 1000

  const visitors24 = new Set<string>()
  let visits24 = 0
  let flow24 = 0
  for (const node of records) {
    const v = unwrap<SiteVisitRecord>(node)
    if (!v) continue
    if (v.at >= cutoff) {
      visits24++
      flow24 += v.flowGranted
      visitors24.add(v.visitorIdShort)
    }
  }
  return {
    visits24h: visits24,
    visitsTotal: meta?.totalVisits ?? 0,
    flowEarned24h: flow24,
    flowEarnedTotal: meta?.totalFlowEarned ?? 0,
    donations: donations.length,
    uniqueVisitors24h: visitors24.size,
  }
}

export { retrieveSiteBundle, buildSgnUrl, shortenIdentity, validateSiteName }
