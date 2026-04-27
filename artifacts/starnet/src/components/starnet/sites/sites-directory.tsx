"use client"

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Globe2, TrendingUp, Sparkles, Heart, Clock, Search, Loader2 } from "lucide-react"
import SiteCard from "./site-card"
import { searchSites, type SiteMetadata } from "@/lib/starnet/sites/site-registry"
import { buildSgnUrl } from "@/lib/starnet/sites/types"

interface SitesDirectoryProps {
  identityId: string
  onNavigate: (url: string) => void
}

type Tab = "featured" | "trending" | "supported" | "recent"

const TABS: { id: Tab; label: string; icon: typeof Sparkles }[] = [
  { id: "featured", label: "مميّزة", icon: Sparkles },
  { id: "trending", label: "الأكثر زيارة", icon: TrendingUp },
  { id: "supported", label: "الأكثر دعماً", icon: Heart },
  { id: "recent", label: "أحدث", icon: Clock },
]

export default function SitesDirectory({ identityId, onNavigate }: SitesDirectoryProps) {
  const [sites, setSites] = useState<SiteMetadata[] | null>(null)
  const [tab, setTab] = useState<Tab>("featured")
  const [query, setQuery] = useState("")

  useEffect(() => {
    let cancelled = false
    setSites(null)
    void searchSites(query).then((r) => {
      if (!cancelled) setSites(r)
    })
    return () => {
      cancelled = true
    }
  }, [query])

  const sorted = useMemo(() => {
    if (!sites) return []
    const arr = [...sites]
    switch (tab) {
      case "trending":
        return arr.sort((a, b) => b.totalVisits - a.totalVisits)
      case "supported":
        return arr.sort((a, b) => b.totalFlowEarned - a.totalFlowEarned)
      case "recent":
        return arr.sort((a, b) => b.updatedAt - a.updatedAt)
      case "featured":
      default:
        return arr.sort(
          (a, b) =>
            b.totalFlowEarned * 2 + b.totalVisits * 0.1 + b.valueTags.length * 5 -
            (a.totalFlowEarned * 2 + a.totalVisits * 0.1 + a.valueTags.length * 5),
        )
    }
  }, [sites, tab])

  const featured = sorted[0]

  return (
    <div className="px-4 py-6 md:px-6 max-w-6xl mx-auto" dir="rtl">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex items-start gap-3"
      >
        <div className="p-2.5 rounded-xl bg-violet-500/15 border border-violet-400/30">
          <Globe2 className="w-5 h-5 text-violet-300" />
        </div>
        <div className="flex-1">
          <h2 className="text-xl font-bold text-white">دليل المواقع على StarNet</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            مواقع لامركزية منشورة من قبل المجتمع — مستضافة في DAG ومحميّة بقيم الشبكة
          </p>
        </div>
      </motion.div>

      <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded-xl bg-[#0d1117] border border-[#1e293b]">
        <Search className="w-4 h-4 text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث عن مواقع باسم أو وصف أو كلمة مفتاحية..."
          className="flex-1 bg-transparent text-sm text-slate-200 placeholder-slate-600 outline-none"
        />
      </div>

      <div className="flex items-center gap-1 mb-5 p-1 bg-[#0d1117] border border-[#1e293b] rounded-xl w-fit">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              tab === t.id
                ? "bg-violet-500/20 text-violet-200 border border-violet-400/40"
                : "text-slate-400 hover:text-slate-200 border border-transparent"
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {sites === null ? (
        <div className="flex items-center justify-center py-16 text-slate-500 gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
          <span className="text-sm">جارٍ تحميل دليل المواقع...</span>
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#1e293b] p-10 text-center">
          <Globe2 className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-300 mb-1">
            {query ? "لا توجد نتائج لبحثك" : "لا توجد مواقع منشورة بعد"}
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            {query ? "جرّب كلمات أخرى" : "كن أوّل من ينشر موقعاً على شبكة StarNet"}
          </p>
          {!query && (
            <button
              onClick={() => onNavigate("sgn://developer")}
              className="px-5 py-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-sm font-bold shadow-lg shadow-violet-500/30 hover:shadow-violet-500/50 transition"
            >
              نشر أوّل موقع
            </button>
          )}
        </div>
      ) : (
        <>
          {tab === "featured" && featured && !query && (
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => onNavigate(buildSgnUrl(featured))}
              className="w-full mb-5 text-right rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-600/15 via-fuchsia-600/10 to-transparent p-6 hover:border-violet-400/60 transition-all relative overflow-hidden group"
            >
              <div className="absolute top-0 right-0 w-64 h-64 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />
              <div className="relative">
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles className="w-4 h-4 text-violet-300" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
                    موقع اليوم المميّز
                  </span>
                </div>
                <h3 className="text-2xl font-bold text-white mb-1.5">{featured.name}</h3>
                {featured.description && (
                  <p className="text-sm text-slate-300 mb-3 line-clamp-2 max-w-2xl">
                    {featured.description}
                  </p>
                )}
                <div className="flex items-center gap-4 text-xs">
                  <span className="text-slate-400">
                    <span className="font-bold text-white">{featured.totalVisits.toLocaleString("ar-EG")}</span> زيارة
                  </span>
                  <span className="text-teal-300">
                    <span className="font-bold">{featured.totalFlowEarned.toFixed(2)}</span> Flow
                  </span>
                  <span className="font-mono text-violet-300/80 truncate max-w-[200px]" dir="ltr">
                    {buildSgnUrl(featured)}
                  </span>
                </div>
              </div>
            </motion.button>
          )}

          <AnimatePresence mode="popLayout">
            <motion.div
              key={tab + query}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              {sorted.map((s) => (
                <SiteCard
                  key={s.siteId}
                  site={s}
                  isOwner={s.ownerId === identityId}
                  onOpen={onNavigate}
                />
              ))}
            </motion.div>
          </AnimatePresence>

          <div className="mt-8 pt-6 border-t border-[#1e293b]/50 text-center">
            <p className="text-xs text-slate-500 mb-3">هل لديك موقع تريد مشاركته مع المجتمع؟</p>
            <button
              onClick={() => onNavigate("sgn://developer")}
              className="px-5 py-2 rounded-lg bg-violet-500/15 border border-violet-400/40 text-violet-200 text-sm font-bold hover:bg-violet-500/25 transition"
            >
              انشر موقعك الآن
            </button>
          </div>
        </>
      )}
    </div>
  )
}
