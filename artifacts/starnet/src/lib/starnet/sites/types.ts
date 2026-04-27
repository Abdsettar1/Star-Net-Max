/**
 * Decentralized Site Hosting — Type definitions
 *
 * A "site" is a static bundle (HTML/CSS/JS/assets) authored by an identity
 * and addressable on the SGN network as `sgn://{ownerShort}.{siteName}/path`.
 * Both metadata and the ZIP payload live in the DAG; the metadata replicates
 * eagerly across peers, while the heavy bundle replicates lazily on demand.
 */

import type { ValueCategory } from "../values/value-engine"

export type SiteValueTag = ValueCategory

export interface SiteMetadata {
  siteId: string
  name: string
  ownerId: string
  ownerShort: string
  ownerAlias?: string
  description: string
  keywords: string[]
  valueTags: SiteValueTag[]
  createdAt: number
  updatedAt: number
  version: number
  zipHash: string
  totalSizeBytes: number
  fileCount: number
  totalVisits: number
  totalFlowEarned: number
  isActive: boolean
}

export interface SitePackage {
  siteId: string
  version: number
  zipBase64: string
  bytes: number
  createdAt: number
}

export interface SiteFiles {
  index: string
  files: Map<string, { content: string | ArrayBuffer; mime: string; isText: boolean }>
  totalBytes: number
}

export interface SiteVisitRecord {
  siteId: string
  visitorIdShort: string
  path: string
  at: number
  flowGranted: number
}

export interface SiteDonationRecord {
  siteId: string
  donorId: string
  ownerId: string
  amount: number
  at: number
  txId: string
}

export interface SiteStats {
  visits24h: number
  visitsTotal: number
  flowEarned24h: number
  flowEarnedTotal: number
  donations: number
  uniqueVisitors24h: number
}

export interface RegisterSiteInput {
  ownerId: string
  ownerAlias?: string
  name: string
  description: string
  keywords: string[]
  valueTags: SiteValueTag[]
  zipFile: File | Blob
}

export interface RegisterSiteResult {
  ok: boolean
  siteId?: string
  sgnUrl?: string
  metadata?: SiteMetadata
  error?: string
  violationDetails?: string[]
}

export const MAX_SITE_BYTES = 10 * 1024 * 1024 // 10 MiB
export const VISIT_FLOW_REWARD = 0.01
export const MAX_FLOW_PER_DAY = 50

export function shortenIdentity(id: string): string {
  return id.slice(0, 8)
}

export function buildSiteId(ownerId: string, name: string): string {
  return `${shortenIdentity(ownerId)}:${name.toLowerCase()}`
}

export function buildSgnUrl(meta: SiteMetadata, path = ""): string {
  const handle = meta.ownerAlias?.toLowerCase().replace(/\s+/g, "-") || meta.ownerShort
  const trimmed = path.replace(/^\/+/, "")
  return trimmed ? `sgn://${handle}.${meta.name}/${trimmed}` : `sgn://${handle}.${meta.name}`
}

const SITE_NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/
export function validateSiteName(name: string): { ok: boolean; error?: string } {
  const trimmed = name.trim().toLowerCase()
  if (!trimmed) return { ok: false, error: "اسم الموقع مطلوب" }
  if (trimmed.length < 3) return { ok: false, error: "اسم الموقع قصير جداً (3 أحرف على الأقل)" }
  if (trimmed.length > 32) return { ok: false, error: "اسم الموقع طويل جداً (32 حرف كحد أقصى)" }
  if (!SITE_NAME_RE.test(trimmed)) {
    return { ok: false, error: "أحرف لاتينية صغيرة وأرقام وشرطات فقط، ولا يبدأ أو ينتهي بشرطة" }
  }
  return { ok: true }
}
