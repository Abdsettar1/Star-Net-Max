"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Loader2, Globe, Heart, Shield, Zap, AlertTriangle, X, Eye, Calendar } from "lucide-react"
import { toast } from "sonner"
import {
  resolveSGNUrl,
  recordVisit,
  donateToSite,
  buildSandboxDocument,
  type SiteMetadata,
} from "@/lib/starnet/sites"
import type { ZipExtractionResult } from "@/lib/starnet/sites/zip-handler"

interface SiteViewerProps {
  url: string
  identityId: string
  onNavigate: (url: string) => void
}

const VALUE_LABEL: Record<string, { label: string; color: string }> = {
  privacy: { label: "خصوصية", color: "bg-violet-500/15 text-violet-300 border-violet-400/30" },
  honesty: { label: "صدق", color: "bg-teal-500/15 text-teal-300 border-teal-400/30" },
  respect: { label: "احترام", color: "bg-amber-500/15 text-amber-300 border-amber-400/30" },
  security: { label: "أمان", color: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30" },
  transparency: { label: "شفافية", color: "bg-sky-500/15 text-sky-300 border-sky-400/30" },
  authenticity: { label: "أصالة", color: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30" },
}

export default function SiteViewer({ url, identityId, onNavigate }: SiteViewerProps) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [meta, setMeta] = useState<SiteMetadata | null>(null)
  const [files, setFiles] = useState<ZipExtractionResult["files"] | null>(null)
  const [path, setPath] = useState("")
  const [donateOpen, setDonateOpen] = useState(false)
  const [donateAmount, setDonateAmount] = useState(5)
  const [donating, setDonating] = useState(false)
  const lastVisitedKey = useRef<string>("")

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        const resolved = await resolveSGNUrl(url)
        if (cancelled) return
        if (!resolved) {
          setError("الموقع غير موجود على شبكة StarNet")
          setLoading(false)
          return
        }
        setMeta(resolved.metadata)
        setFiles(resolved.files)
        setPath(resolved.path)
        setLoading(false)
        const visitKey = `${resolved.metadata.siteId}:${url}`
        if (lastVisitedKey.current !== visitKey) {
          lastVisitedKey.current = visitKey
          void recordVisit(resolved.metadata.siteId, identityId, resolved.path)
        }
      } catch (e) {
        if (cancelled) return
        setError(e instanceof Error ? e.message : "فشل تحميل الموقع")
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [url, identityId])

  const srcDoc = useMemo(() => {
    if (!files) return ""
    return buildSandboxDocument(files, path)
  }, [files, path])

  const handleDonate = async () => {
    if (!meta || donating) return
    setDonating(true)
    const result = await donateToSite(meta.siteId, identityId, donateAmount)
    setDonating(false)
    if (result.ok) {
      toast.success(`تبرّعتَ بـ ${donateAmount} Flow لـ ${meta.name}`, {
        description: "شكراً لدعمك المحتوى المستقل",
      })
      setDonateOpen(false)
    } else {
      toast.error(result.error ?? "فشل التبرع")
    }
  }

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-4">
        <Loader2 className="w-10 h-10 text-violet-400 animate-spin" />
        <div className="text-sm">جارٍ استرجاع الموقع من شبكة StarNet…</div>
        <div className="text-[11px] font-mono text-slate-600" dir="ltr">{url}</div>
      </div>
    )
  }

  if (error || !meta || !files) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center gap-4 px-6">
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
          <AlertTriangle className="w-8 h-8 text-rose-400" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white mb-1">تعذّر فتح الموقع</h3>
          <p className="text-sm text-slate-400">{error}</p>
          <p className="text-[11px] font-mono text-slate-600 mt-2" dir="ltr">{url}</p>
        </div>
        <button
          onClick={() => onNavigate("sgn://developer")}
          className="px-4 py-2 rounded-lg bg-violet-500/15 border border-violet-400/30 text-sm font-semibold text-violet-200 hover:bg-violet-500/25 transition"
        >
          العودة إلى مركز المطورين
        </button>
      </div>
    )
  }

  const isOwner = meta.ownerId === identityId

  return (
    <div className="h-full flex flex-col bg-[#070b12]">
      {/* Site chrome */}
      <div className="flex items-center gap-3 px-4 py-2.5 bg-gradient-to-r from-[#0a0f18] via-[#0d1117] to-[#0a0f18] border-b border-violet-500/20">
        <div className="p-1.5 rounded-lg bg-violet-500/15 border border-violet-400/30">
          <Globe className="w-4 h-4 text-violet-300" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-white truncate">{meta.name}</h3>
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30">
              <Shield className="w-3 h-3 text-emerald-400" />
              <span className="text-[10px] text-emerald-400 font-bold">SGN</span>
            </div>
            {meta.valueTags.slice(0, 3).map((t) => {
              const v = VALUE_LABEL[t]
              if (!v) return null
              return (
                <span key={t} className={`text-[10px] px-1.5 py-0.5 rounded-full border ${v.color}`}>
                  {v.label}
                </span>
              )
            })}
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-[10px] text-slate-500">
            <span className="font-mono" dir="ltr">{`sgn://${meta.ownerAlias?.toLowerCase().replace(/\s+/g, "-") || meta.ownerShort}.${meta.name}${path && path !== "index.html" ? "/" + path : ""}`}</span>
            <span className="flex items-center gap-1">
              <Eye className="w-3 h-3" />
              {meta.totalVisits.toLocaleString("ar-EG")}
            </span>
            <span className="flex items-center gap-1 text-teal-400/80">
              <Zap className="w-3 h-3" />
              {meta.totalFlowEarned.toFixed(2)}
            </span>
            <span className="flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              v{meta.version}
            </span>
          </div>
        </div>
        {!isOwner && (
          <button
            onClick={() => setDonateOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-rose-500/20 to-fuchsia-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold hover:from-rose-500/30 hover:to-fuchsia-500/30 transition-all"
          >
            <Heart className="w-3.5 h-3.5" />
            تبرّع بالتدفق
          </button>
        )}
      </div>

      {/* Sandboxed iframe */}
      <iframe
        title={meta.name}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        className="flex-1 w-full bg-white"
      />

      {/* Donate modal */}
      <AnimatePresence>
        {donateOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDonateOpen(false)}
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-[90vw] max-w-md rounded-2xl bg-gradient-to-br from-[#0d1117] via-[#0a0f18] to-[#0d1117] border border-rose-500/30 p-6 shadow-2xl"
            >
              <button
                onClick={() => setDonateOpen(false)}
                className="absolute top-3 left-3 p-1 rounded-lg hover:bg-white/5"
              >
                <X className="w-4 h-4 text-slate-400" />
              </button>
              <div className="flex items-start gap-3 mb-5">
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30">
                  <Heart className="w-5 h-5 text-rose-300" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">ادعم {meta.name}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">يذهب التبرع مباشرةً إلى صاحب الموقع</p>
                </div>
              </div>
              <label className="block text-xs text-slate-400 mb-2">المبلغ (Flow)</label>
              <div className="flex items-center gap-2 mb-4">
                {[1, 5, 10, 25].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setDonateAmount(amt)}
                    className={`flex-1 py-2 rounded-lg text-sm font-bold border transition-all ${
                      donateAmount === amt
                        ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                        : "bg-[#0a0f18] border-[#1e293b] text-slate-400 hover:border-rose-500/30"
                    }`}
                  >
                    {amt}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={donateAmount}
                onChange={(e) => setDonateAmount(Number(e.target.value) || 0)}
                className="w-full px-3 py-2.5 bg-[#0a0f18] border border-[#1e293b] rounded-lg text-sm text-slate-200 outline-none focus:border-rose-500/50 mb-5"
              />
              <button
                onClick={handleDonate}
                disabled={donating || donateAmount <= 0}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-fuchsia-600 text-white font-bold text-sm shadow-lg shadow-rose-500/30 disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-rose-500/50 transition-all"
              >
                {donating ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    جارٍ التبرع…
                  </span>
                ) : (
                  `تبرّع بـ ${donateAmount} Flow`
                )}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
