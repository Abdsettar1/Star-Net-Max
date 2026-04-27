/**
 * Site Storage — wraps the DAG with binary-safe primitives for site bundles.
 * The ZIP itself is base64-encoded inside a JSON envelope so it can ride on
 * the existing JSON-only DAG without touching the storage layer.
 */

import { distributedDAG } from "../storage/distributed-dag"
import { blobToBase64, base64ToBlob } from "./zip-handler"
import type { SitePackage } from "./types"

export const SITE_META_PREFIX = "site:"
export const SITE_ZIP_PREFIX = "sitezip:"
export const SITE_NAME_INDEX_PREFIX = "sitename:"
export const SITE_VISIT_PREFIX = "sitevisit:"
export const SITE_DONATION_PREFIX = "sitedonation:"

export async function storeSiteBundle(
  siteId: string,
  version: number,
  zipBlob: Blob,
): Promise<{ zipHash: string; bytes: number }> {
  const zipBase64 = await blobToBase64(zipBlob)
  const pkg: SitePackage = {
    siteId,
    version,
    zipBase64,
    bytes: zipBlob.size,
    createdAt: Date.now(),
  }
  const hash = await distributedDAG.put(`${SITE_ZIP_PREFIX}${siteId}`, pkg)
  return { zipHash: hash, bytes: zipBlob.size }
}

export async function retrieveSiteBundle(siteId: string): Promise<Blob | null> {
  const node = (await distributedDAG.get(`${SITE_ZIP_PREFIX}${siteId}`)) as
    | { data?: SitePackage }
    | SitePackage
    | undefined
  if (!node) return null
  const pkg = (node as { data?: SitePackage }).data ?? (node as SitePackage)
  if (!pkg?.zipBase64) return null
  return base64ToBlob(pkg.zipBase64, "application/zip")
}

export function makeSiteNameIndexKey(ownerShort: string, name: string): string {
  return `${SITE_NAME_INDEX_PREFIX}${ownerShort}:${name.toLowerCase()}`
}
