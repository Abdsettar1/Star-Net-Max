"use client"

import { useEffect, useMemo, useState } from "react"
import { motion } from "framer-motion"
import { Code2, Search, Sparkles, Globe2, Layers, Activity, Plus } from "lucide-react"
import SiteUploader from "@/components/starnet/sites/site-uploader"
import SiteCard from "@/components/starnet/sites/site-card"
import { useSiteHosting } from "@/hooks/use-site-hosting"
import type { LiquidIdentityData } from "@/lib/starnet/core"
import type { SiteValueTag, SiteMetadata } from "@/lib/starnet/sites/types"

interface DeveloperPortalProps {
  identity: LiquidIdentityData
  onNavigate: (url: string) => void
}

const VALUE_FILTERS: { tag: SiteValueTag; label: string }[] = [
  { tag: "privacy", label: "خصوصية" },
  { tag: "honesty", label: "صدق" },
  { tag: "respect", label: "احترام" },
  { tag: "security", label: "أمان" },
  { tag: "transparency", label: "شفافية" },
  { tag: "authenticity", label: "أصالة" },
]

export default function DeveloperPortal({ identity, onNavigate }: DeveloperPortalProps) {
  const hosting = useSiteHosting(identity.id, identity.displayName)
  const [tab, setTab] = useState<"publish" | "mine" | "explore">("mine")
  const [publishing, setPublishing] = useState(false)
  const [explorerQuery, setExplorerQuery] = useState("")
  const [filters, setFilters] = useState<SiteValueTag[]>([])
  const [explorerResults, setExplorerResults] = useState<SiteMetadata[] | null>(null)

  useEffect(() => {
    if (tab !== "explore") return
    let cancelled = false
    void hosting.search(explorerQuery, filters.length ? filters : undefined).then((r) => {
      if (!cancelled) setExplorerResults(r)
    })
    return () => {
      cancelled = true
    }
  }, [tab, explorerQuery, filters, hosting])

  const stats = useMemo(() => {
    const totalVisits = hosting.mySites.reduce((s, x) => s + x.totalVisits, 0)
    const totalEarned = hosting.mySites.reduce((s, x) => s + x.totalFlowEarned, 0)
    const totalSize = hosting.mySites.reduce((s, x) => s + x.totalSizeBytes, 0)
    return { totalVisits, totalEarned, totalSize, count: hosting.mySites.length }
  }, [hosting.mySites])

  const handlePublish: typeof hosting.publish = async (input) => {
    setPublishing(true)
    try {
      return await hosting.publish(input)
    } finally {
      setPublishing(false)
    }
  }

  const handleDelete = async (siteId: string) => {
    const r = await hosting.remove(siteId)
    if (!r.ok && r.error) console.error(r.error)
  }

  return (
    <div className="min-h-[calc(100vh-8rem)] px-4 py-6 md:px-8 md:py-10 max-w-6xl mx-auto" dir="rtl">
      {/* Hero */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-8 rounded-3xl border border-violet-500/30 bg-gradient-to-br from-violet-600/10 via-fuchsia-600/5 to-transparent p-6 md:p-8 relative overflow-hidden"
      >
        <div className="absolute top-0 right-0 w-72 h-72 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />
        <div className="relative flex items-start gap-4">
          <div className="p-3 rounded-2xl bg-violet-500/20 border border-violet-400/40 shadow-lg shadow-violet-500/30">
            <Code2 className="w-7 h-7 text-violet-200" />
          </div>
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-bold text-white mb-2">مركز المطورين</h1>
            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              انشر مواقعك على شبكة StarNet اللامركزية. كل موقع يحصل على عنوان <span className="font-mono text-violet-300">sgn://</span> فريد، يُخزَّن في DAG ويُوزَّع عبر الأقران، ويربح Flow بناءً على الزيارات والتبرعات.
            </p>
          </div>
        </div>
      </motion.div>

      {/* Stats grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {[
          { label: "مواقعك", value: stats.count, icon: Globe2, color: "violet" },
          { label: "إجمالي الزيارات", value: stats.totalVisits.toLocaleString("ar-EG"), icon: Activity, color: "teal" },
          { label: "Flow المكتسب", value: stats.totalEarned.toFixed(2), icon: Sparkles, color: "amber" },
          { label: "المساحة", value: `${(stats.totalSize / 1024).toFixed(1)} KB`, icon: Layers, color: "sky" },
        ].map((s) => (
          <motion.div
            key={s.label}
            whileHover={{ y: -2 }}
            className="rounded-xl border border-[#1e293b]/70 bg-[#0d1117] p-3"
          >
            <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-1">
              <s.icon className="w-3.5 h-3.5" />
              {s.label}
            </div>
            <div className="text-xl font-bold text-white font-mono">{s.value}</div>
          </motion.div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 mb-6 p-1 bg-[#0d1117] border border-[#1e293b]/70 rounded-xl w-fit">
        {[
          { id: "mine", label: "مواقعي", count: hosting.mySites.length },
          { id: "publish", label: "نشر جديد", icon: Plus },
          { id: "explore", label: "استكشف الشبكة" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              tab === t.id
                ? "bg-violet-500/20 text-violet-200 border border-violet-400/40"
                : "text-slate-400 hover:text-slate-200 border border-transparent"
            }`}
          >
            {t.icon && <t.icon className="w-3.5 h-3.5" />}
            {t.label}
            {typeof t.count === "number" && (
              <span className="text-[10px] font-mono opacity-70">({t.count})</span>
            )}
          </button>
        ))}
      </div>

      {tab === "publish" && (
        <SiteUploader publishing={publishing} onPublish={handlePublish} onCheckName={hosting.checkName} />
      )}

      {tab === "mine" && (
        <div>
          {hosting.loading ? (
            <div className="text-center text-slate-500 py-12">جارٍ التحميل…</div>
          ) : hosting.mySites.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#1e293b] p-10 text-center">
              <Globe2 className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-300 mb-1">لم تنشر أي موقع بعد</h3>
              <p className="text-xs text-slate-500 mb-4">ابدأ بنشر أول موقع لك على شبكة StarNet</p>
              <button
                onClick={() => setTab("publish")}
                className="px-5 py-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-sm font-bold shadow-lg shadow-violet-500/30 hover:shadow-violet-500/50 transition"
              >
                نشر أول موقع
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {hosting.mySites.map((s) => (
                <SiteCard key={s.siteId} site={s} isOwner onOpen={onNavigate} onDelete={handleDelete} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "explore" && (
        <div>
          <div className="rounded-xl border border-[#1e293b]/70 bg-[#0d1117] p-4 mb-4">
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-slate-500" />
              <input
                type="text"
                value={explorerQuery}
                onChange={(e) => setExplorerQuery(e.target.value)}
                placeholder="ابحث عن مواقع باسم أو وصف أو كلمة مفتاحية…"
                className="flex-1 bg-transparent text-sm text-slate-200 placeholder-slate-600 outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VALUE_FILTERS.map((f) => {
                const active = filters.includes(f.tag)
                return (
                  <button
                    key={f.tag}
                    onClick={() =>
                      setFilters((p) => (p.includes(f.tag) ? p.filter((x) => x !== f.tag) : [...p, f.tag]))
                    }
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                      active
                        ? "bg-violet-500/15 border-violet-400/40 text-violet-200"
                        : "bg-transparent border-[#1e293b] text-slate-500 hover:border-slate-700"
                    }`}
                  >
                    {f.label}
                  </button>
                )
              })}
            </div>
          </div>

          {explorerResults === null ? (
            <div className="text-center text-slate-500 py-12">جارٍ البحث…</div>
          ) : explorerResults.length === 0 ? (
            <div className="text-center text-slate-500 py-12 text-sm">لا توجد نتائج</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {explorerResults.map((s) => (
                <SiteCard key={s.siteId} site={s} isOwner={s.ownerId === identity.id} onOpen={onNavigate} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
