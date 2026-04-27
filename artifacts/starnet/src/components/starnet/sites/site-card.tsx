"use client"

import { motion } from "framer-motion"
import { Globe, Eye, Zap, Calendar, Trash2, ExternalLink, Tag } from "lucide-react"
import { buildSgnUrl } from "@/lib/starnet/sites/types"
import type { SiteMetadata } from "@/lib/starnet/sites/types"

interface SiteCardProps {
  site: SiteMetadata
  isOwner: boolean
  onOpen: (url: string) => void
  onDelete?: (siteId: string) => void
}

const VALUE_LABEL: Record<string, { label: string; color: string }> = {
  privacy: { label: "خصوصية", color: "text-violet-300 bg-violet-500/10 border-violet-400/30" },
  honesty: { label: "صدق", color: "text-teal-300 bg-teal-500/10 border-teal-400/30" },
  respect: { label: "احترام", color: "text-amber-300 bg-amber-500/10 border-amber-400/30" },
  security: { label: "أمان", color: "text-emerald-300 bg-emerald-500/10 border-emerald-400/30" },
  transparency: { label: "شفافية", color: "text-sky-300 bg-sky-500/10 border-sky-400/30" },
  authenticity: { label: "أصالة", color: "text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-400/30" },
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleDateString("ar-EG", { day: "2-digit", month: "short", year: "numeric" })
}

export default function SiteCard({ site, isOwner, onOpen, onDelete }: SiteCardProps) {
  const sgnUrl = buildSgnUrl(site)
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      whileHover={{ y: -2 }}
      className="group rounded-xl border border-[#1e293b]/70 bg-gradient-to-br from-[#0d1117] to-[#0a0f18] p-4 hover:border-violet-500/40 transition-all overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-violet-500/10 border border-violet-400/20 group-hover:bg-violet-500/20 transition-colors">
            <Globe className="w-4 h-4 text-violet-300" />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-white truncate">{site.name}</h4>
            <p className="text-[10px] font-mono text-slate-500 truncate" dir="ltr">{sgnUrl}</p>
          </div>
        </div>
        {isOwner && onDelete && (
          <button
            onClick={() => onDelete(site.siteId)}
            className="opacity-0 group-hover:opacity-100 p-1.5 rounded-md hover:bg-rose-500/10 text-slate-500 hover:text-rose-400 transition-all"
            title="حذف"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {site.description && (
        <p className="text-xs text-slate-400 mb-3 line-clamp-2 leading-relaxed">{site.description}</p>
      )}

      {site.valueTags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {site.valueTags.slice(0, 4).map((tag) => {
            const v = VALUE_LABEL[tag]
            if (!v) return null
            return (
              <span key={tag} className={`text-[10px] px-1.5 py-0.5 rounded-full border ${v.color}`}>
                {v.label}
              </span>
            )
          })}
        </div>
      )}

      {site.keywords.length > 0 && (
        <div className="flex items-center gap-1 mb-3 flex-wrap">
          <Tag className="w-3 h-3 text-slate-600" />
          {site.keywords.slice(0, 3).map((k) => (
            <span key={k} className="text-[10px] text-slate-500">#{k}</span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-3 border-t border-[#1e293b]/50">
        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <Eye className="w-3 h-3" />
            {site.totalVisits.toLocaleString("ar-EG")}
          </span>
          <span className="flex items-center gap-1 text-teal-400/80">
            <Zap className="w-3 h-3" />
            {site.totalFlowEarned.toFixed(2)}
          </span>
          <span className="flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            {formatDate(site.updatedAt)}
          </span>
          <span className="text-slate-600 font-mono">{formatBytes(site.totalSizeBytes)}</span>
        </div>
        <button
          onClick={() => onOpen(sgnUrl)}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/30 text-[11px] font-bold text-violet-200 hover:bg-violet-500/25 transition-colors"
        >
          فتح
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </motion.div>
  )
}
