/**
 * Site Resolver — translates a sgn:// URL into a concrete site bundle and
 * a requested path within that bundle. Supported URL shapes:
 *
 *   sgn://{ownerShort}.{name}              → index.html
 *   sgn://{ownerShort}.{name}/path/to.html → that path
 *   sgn://{siteId}                         → fallback by raw siteId
 */

import { distributedDAG } from "../storage/distributed-dag"
import { SITE_META_PREFIX, makeSiteNameIndexKey, retrieveSiteBundle } from "./site-storage"
import { extractZip, type ZipExtractionResult } from "./zip-handler"
import type { SiteMetadata } from "./types"

export interface ResolvedSite {
  metadata: SiteMetadata
  path: string
  files: ZipExtractionResult["files"]
}

function unwrap<T>(node: unknown): T | null {
  if (!node) return null
  const env = node as { data?: T }
  if (env && typeof env === "object" && "data" in env && env.data !== undefined) return env.data as T
  return node as T
}

export interface ParsedSgnUrl {
  ownerShort?: string
  name: string
  path: string
}

export function parseSgnSiteUrl(url: string): ParsedSgnUrl | null {
  if (!url.startsWith("sgn://")) return null
  const rest = url.slice("sgn://".length)
  if (!rest) return null
  const slashIdx = rest.indexOf("/")
  const host = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest
  const path = slashIdx >= 0 ? rest.slice(slashIdx + 1) : ""

  // Reject the well-known system routes
  const reserved = new Set([
    "home", "search", "messages", "creator", "vpn", "apps", "browser", "developer", "sites", "app",
  ])
  if (reserved.has(host)) return null

  if (host.includes(".")) {
    const [ownerShort, ...rest] = host.split(".")
    return { ownerShort, name: rest.join("."), path }
  }
  return { name: host, path }
}

export async function resolveSGNUrl(url: string): Promise<ResolvedSite | null> {
  const parsed = parseSgnSiteUrl(url)
  if (!parsed) return null

  let siteId: string | null = null

  if (parsed.ownerShort) {
    const idx = await distributedDAG.get(makeSiteNameIndexKey(parsed.ownerShort, parsed.name))
    const ref = unwrap<{ siteId: string }>(idx)
    siteId = ref?.siteId ?? null
  }

  if (!siteId) {
    // Fallback: scan all metadata for a name match (handles missing index)
    const all = await distributedDAG.query(SITE_META_PREFIX)
    for (const node of all) {
      const m = unwrap<SiteMetadata>(node)
      if (!m || !m.isActive) continue
      if (m.name === parsed.name.toLowerCase() && (!parsed.ownerShort || m.ownerShort === parsed.ownerShort)) {
        siteId = m.siteId
        break
      }
    }
  }

  if (!siteId) return null

  const meta = unwrap<SiteMetadata>(await distributedDAG.get(`${SITE_META_PREFIX}${siteId}`))
  if (!meta || !meta.isActive) return null

  const blob = await retrieveSiteBundle(siteId)
  if (!blob) return null

  const extracted = await extractZip(blob)
  return { metadata: meta, path: parsed.path || extracted.files.index, files: extracted.files }
}

export function isSgnSiteUrl(url: string): boolean {
  return parseSgnSiteUrl(url) !== null
}
