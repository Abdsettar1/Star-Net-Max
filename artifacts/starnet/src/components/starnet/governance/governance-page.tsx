"use client"

/**
 * Governance Page — proposals + voting.
 *
 * Lists all current proposals from `governanceEngine`, lets the user
 * cast or change a vote (Flow-charged through the engine), and create
 * new proposals. Each proposal shows live tallies, time remaining,
 * and the voter's current selection.
 */

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  ScrollText,
  Trophy,
  Vote as VoteIcon,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"
import type { LiquidIdentityData } from "@/lib/starnet/core"
import {
  governanceEngine,
  type Proposal,
  type ProposalCategory,
} from "@/lib/starnet/governance/governance-engine"

interface GovernancePageProps {
  identity: LiquidIdentityData
}

const CATEGORY_LABELS: Record<ProposalCategory, string> = {
  protocol: "البروتوكول",
  treasury: "الخزينة",
  policy: "السياسات",
  feature: "الميزات",
  community: "المجتمع",
}

const CATEGORY_COLORS: Record<ProposalCategory, string> = {
  protocol: "#a855f7",
  treasury: "#f59e0b",
  policy: "#06b6d4",
  feature: "#10b981",
  community: "#ec4899",
}

function timeRemaining(endsAt: number): string {
  const diff = endsAt - Date.now()
  if (diff <= 0) return "مغلق"
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  if (days > 0) return `${days} يوم متبقّي`
  return `${hours} ساعة متبقّية`
}

export default function GovernancePage({ identity }: GovernancePageProps) {
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [statusFilter, setStatusFilter] = useState<"active" | "all">("active")
  const [castingFor, setCastingFor] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [showForm, setShowForm] = useState(false)

  // Form state
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [category, setCategory] = useState<ProposalCategory>("community")
  const [optionsText, setOptionsText] = useState("موافق\nغير موافق")

  useEffect(() => {
    let cancelled = false
    void governanceEngine.initialize().then(() => {
      if (!cancelled) setProposals(governanceEngine.getProposals())
    })
    const refresh = () => setProposals(governanceEngine.getProposals())
    governanceEngine.on("proposalCreated", refresh)
    governanceEngine.on("voteCast", refresh)
    return () => {
      cancelled = true
      governanceEngine.off("proposalCreated", refresh)
      governanceEngine.off("voteCast", refresh)
    }
  }, [])

  const visible = useMemo(() => {
    if (statusFilter === "active") {
      return proposals.filter((p) => p.status === "active")
    }
    return proposals
  }, [proposals, statusFilter])

  const handleVote = async (proposal: Proposal, optionId: string) => {
    setCastingFor(proposal.id)
    try {
      await governanceEngine.castVote(proposal.id, identity.id, optionId)
      toast.success("تم تسجيل صوتك")
    } catch (err) {
      toast.error("تعذّر التصويت", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setCastingFor(null)
    }
  }

  const handleCreate = async () => {
    if (!title.trim() || !description.trim()) {
      toast.error("العنوان والوصف مطلوبان")
      return
    }
    const opts = optionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
    if (opts.length < 2) {
      toast.error("يجب توفير خيارين على الأقل")
      return
    }
    setCreating(true)
    try {
      await governanceEngine.createProposal({
        title,
        description,
        category,
        options: opts.map((label) => ({ label })),
        authorId: identity.id,
        authorName: `أنت (${identity.id.slice(0, 8)})`,
      })
      toast.success("تم إنشاء الاقتراح")
      setTitle("")
      setDescription("")
      setOptionsText("موافق\nغير موافق")
      setShowForm(false)
    } catch (err) {
      toast.error("فشل إنشاء الاقتراح", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="min-h-full p-4 md:p-6 bg-[#080c14]">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-center">
              <VoteIcon className="w-5 h-5 text-violet-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">حوكمة StarNet</h1>
              <p className="text-xs text-slate-500">
                صوت = هوية واحدة · كل صوت يكلّف 1 تدفق
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <div className="flex rounded-lg border border-[#2d2d5a] overflow-hidden">
              <button
                onClick={() => setStatusFilter("active")}
                className={`px-3 py-2 text-xs ${statusFilter === "active" ? "bg-violet-500/20 text-violet-300" : "text-slate-400"}`}
              >
                نشطة
              </button>
              <button
                onClick={() => setStatusFilter("all")}
                className={`px-3 py-2 text-xs ${statusFilter === "all" ? "bg-violet-500/20 text-violet-300" : "text-slate-400"}`}
              >
                كل الاقتراحات
              </button>
            </div>
            <button
              onClick={() => setShowForm((v) => !v)}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-violet-500 text-white text-sm font-medium hover:bg-violet-400 transition-colors"
            >
              <Plus className="w-4 h-4" />
              اقتراح جديد
            </button>
          </div>
        </div>

        {/* New proposal form */}
        <AnimatePresence>
          {showForm && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="rounded-2xl bg-[#0d1117] border border-[#1e293b] p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="عنوان الاقتراح"
                    className="md:col-span-2 px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-violet-500/50 focus:outline-none text-white text-sm"
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProposalCategory)}
                    className="px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-violet-500/50 focus:outline-none text-white text-sm"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="اشرح مقترحك بوضوح..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-violet-500/50 focus:outline-none text-white text-sm resize-none"
                />
                <div>
                  <label className="text-xs text-slate-400 block mb-1">
                    خيارات التصويت (سطر لكل خيار)
                  </label>
                  <textarea
                    value={optionsText}
                    onChange={(e) => setOptionsText(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-violet-500/50 focus:outline-none text-white text-sm resize-none font-mono"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={handleCreate}
                    disabled={creating}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-500 text-white text-sm font-medium hover:bg-violet-400 disabled:opacity-50 transition-colors"
                  >
                    {creating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ScrollText className="w-4 h-4" />
                    )}
                    نشر الاقتراح
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Proposals */}
        <div className="space-y-4">
          {visible.length === 0 && (
            <div className="text-center py-12 text-slate-500 text-sm">
              لا توجد اقتراحات في هذا التصنيف.
            </div>
          )}
          {visible.map((p) => {
            const userVote = governanceEngine.getUserVote(p.id, identity.id)
            const isClosed = p.status !== "active"
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-[#0d1117] border border-[#1e293b] p-4 md:p-5"
              >
                <div className="flex items-start justify-between gap-3 mb-2 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-medium text-white mb-1">
                      {p.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span
                        className="px-2 py-0.5 rounded text-[10px]"
                        style={{
                          backgroundColor: `${CATEGORY_COLORS[p.category]}15`,
                          color: CATEGORY_COLORS[p.category],
                          border: `1px solid ${CATEGORY_COLORS[p.category]}30`,
                        }}
                      >
                        {CATEGORY_LABELS[p.category]}
                      </span>
                      <span>{p.authorName ?? p.authorId.slice(0, 10)}</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {timeRemaining(p.endsAt)}
                      </span>
                    </div>
                  </div>
                  {p.status === "passed" && (
                    <span className="flex items-center gap-1 text-xs text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> اعتُمد
                    </span>
                  )}
                  {p.status === "rejected" && (
                    <span className="flex items-center gap-1 text-xs text-rose-400">
                      <XCircle className="w-3.5 h-3.5" /> رُفض
                    </span>
                  )}
                  {p.status === "expired" && (
                    <span className="flex items-center gap-1 text-xs text-slate-500">
                      <Trophy className="w-3.5 h-3.5" /> انتهى
                    </span>
                  )}
                </div>

                <p className="text-sm text-slate-300 mb-4 leading-relaxed">
                  {p.description}
                </p>

                <div className="space-y-2">
                  {p.options.map((opt) => {
                    const count = p.tally[opt.id] || 0
                    const pct = p.totalVotes > 0
                      ? Math.round((count / p.totalVotes) * 100)
                      : 0
                    const selected = userVote?.optionId === opt.id
                    return (
                      <button
                        key={opt.id}
                        onClick={() => !isClosed && handleVote(p, opt.id)}
                        disabled={isClosed || castingFor === p.id || selected}
                        className={`w-full text-right px-3 py-2.5 rounded-lg border transition-all relative overflow-hidden ${
                          selected
                            ? "bg-violet-500/15 border-violet-500/50"
                            : isClosed
                              ? "bg-[#080c14] border-[#1e293b] opacity-70"
                              : "bg-[#080c14] border-[#1e293b] hover:border-violet-500/30"
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 right-0 bg-violet-500/10 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="text-xs text-slate-500 font-mono">
                            {pct}% · {count}
                          </span>
                          <span className="text-sm text-white flex items-center gap-2">
                            {selected && (
                              <CheckCircle2 className="w-4 h-4 text-violet-400" />
                            )}
                            {opt.label}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>{p.totalVotes} صوت إجمالاً</span>
                  {castingFor === p.id && (
                    <span className="flex items-center gap-1 text-violet-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      تسجيل صوتك...
                    </span>
                  )}
                </div>
              </motion.div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
