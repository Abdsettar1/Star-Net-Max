/**
 * useSiteHosting — React-flavored facade over the site-registry layer.
 * Centralizes loading state, the owned-site list, and the registration flow
 * so UI components stay declarative.
 */

import { useCallback, useEffect, useState } from "react"
import {
  registerSite,
  updateSite,
  deleteSite,
  listSitesByOwner,
  searchSites,
  getSiteStats,
  donateToSite,
  isSiteNameAvailable,
  type SiteMetadata,
  type SiteStats,
} from "@/lib/starnet/sites/site-registry"
import type { RegisterSiteInput, RegisterSiteResult, SiteValueTag } from "@/lib/starnet/sites/types"

export interface UseSiteHostingResult {
  loading: boolean
  myCount: number
  mySites: SiteMetadata[]
  publicSites: SiteMetadata[]
  refresh: () => Promise<void>
  publish: (input: Omit<RegisterSiteInput, "ownerId">) => Promise<RegisterSiteResult>
  update: (siteId: string, zip: Blob, patch?: Partial<Pick<SiteMetadata, "description" | "keywords" | "valueTags">>) => Promise<RegisterSiteResult>
  remove: (siteId: string) => Promise<{ ok: boolean; error?: string }>
  donate: (siteId: string, amount: number) => Promise<{ ok: boolean; error?: string; txId?: string }>
  fetchStats: (siteId: string) => Promise<SiteStats>
  search: (query: string, valueTags?: SiteValueTag[]) => Promise<SiteMetadata[]>
  checkName: (name: string) => Promise<boolean>
}

export function useSiteHosting(ownerId: string, ownerAlias?: string): UseSiteHostingResult {
  const [mySites, setMySites] = useState<SiteMetadata[]>([])
  const [publicSites, setPublicSites] = useState<SiteMetadata[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [mine, all] = await Promise.all([
        listSitesByOwner(ownerId),
        searchSites(""),
      ])
      setMySites(mine)
      setPublicSites(all)
    } finally {
      setLoading(false)
    }
  }, [ownerId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const publish = useCallback<UseSiteHostingResult["publish"]>(
    async (input) => {
      const result = await registerSite({ ...input, ownerId, ownerAlias })
      if (result.ok) await refresh()
      return result
    },
    [ownerId, ownerAlias, refresh],
  )

  const update = useCallback<UseSiteHostingResult["update"]>(
    async (siteId, zip, patch) => {
      const result = await updateSite(siteId, zip, patch)
      if (result.ok) await refresh()
      return result
    },
    [refresh],
  )

  const remove = useCallback(
    async (siteId: string) => {
      const result = await deleteSite(siteId, ownerId)
      if (result.ok) await refresh()
      return result
    },
    [ownerId, refresh],
  )

  const donate = useCallback(
    async (siteId: string, amount: number) => {
      const result = await donateToSite(siteId, ownerId, amount)
      if (result.ok) await refresh()
      return result
    },
    [ownerId, refresh],
  )

  const fetchStats = useCallback((siteId: string) => getSiteStats(siteId), [])
  const search = useCallback(
    (query: string, valueTags?: SiteValueTag[]) => searchSites(query, { valueTags }),
    [],
  )
  const checkName = useCallback((name: string) => isSiteNameAvailable(ownerId, name), [ownerId])

  return {
    loading,
    myCount: mySites.length,
    mySites,
    publicSites,
    refresh,
    publish,
    update,
    remove,
    donate,
    fetchStats,
    search,
    checkName,
  }
}
