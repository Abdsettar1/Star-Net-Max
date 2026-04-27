"use client"

/**
 * Wallet Page — full Flow ledger view + send/copy/QR.
 *
 * Shows the user's current Flow balance, a paginated transaction
 * history, a "send Flow" form (with the deferred-effort consent
 * confirmation built into the Flow economy), and the user's identity
 * id with one-tap copy. All numbers come from the live `flowEconomy`
 * engine — there is no mocked data here.
 */

import { useEffect, useMemo, useState } from "react"
import { motion } from "framer-motion"
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  Copy,
  Loader2,
  Send,
  Sparkles,
  Wallet as WalletIcon,
} from "lucide-react"
import { toast } from "sonner"
import { flowEconomy, type FlowTransaction, type LiquidIdentityData } from "@/lib/starnet/core"

interface WalletPageProps {
  identity: LiquidIdentityData
}

const PAGE_SIZE = 15

function formatTime(ts: number): string {
  const date = new Date(ts)
  return date.toLocaleString("ar-EG", {
    dateStyle: "short",
    timeStyle: "short",
  })
}

function txDescription(tx: FlowTransaction): string {
  if (tx.reason) return tx.reason
  switch (tx.type) {
    case "consume":
      return "إنفاق"
    case "transfer":
      return "تحويل"
    case "grant":
      return "منحة"
    default:
      return "معاملة"
  }
}

export default function WalletPage({ identity }: WalletPageProps) {
  const [balance, setBalance] = useState<number>(() =>
    flowEconomy.getBalance(identity.id),
  )
  const [transactions, setTransactions] = useState<FlowTransaction[]>(() =>
    flowEconomy.getTransactions(identity.id),
  )
  const [page, setPage] = useState(0)
  const [recipient, setRecipient] = useState("")
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [sending, setSending] = useState(false)

  const refresh = () => {
    setBalance(flowEconomy.getBalance(identity.id))
    setTransactions(flowEconomy.getTransactions(identity.id))
  }

  useEffect(() => {
    refresh()
    // Refresh whenever the document becomes visible again — handy
    // because Flow updates can come from background activity.
    const onVisible = () => refresh()
    window.addEventListener("focus", onVisible)
    return () => window.removeEventListener("focus", onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.id])

  const visibleTx = useMemo(() => {
    const start = page * PAGE_SIZE
    return transactions.slice(start, start + PAGE_SIZE)
  }, [transactions, page])

  const totalPages = Math.max(1, Math.ceil(transactions.length / PAGE_SIZE))

  const aggregated = useMemo(() => {
    let earned = 0
    let spent = 0
    transactions.forEach((tx) => {
      if (tx.type === "grant") earned += tx.amount
      else if (tx.type === "consume") spent += tx.amount
      else if (tx.type === "transfer") {
        if (tx.fromId === identity.id) spent += tx.amount
        if (tx.toId === identity.id) earned += tx.amount
      }
    })
    return { earned, spent }
  }, [transactions, identity.id])

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(identity.id)
      toast.success("تم نسخ معرّف الهوية")
    } catch {
      toast.error("تعذّر نسخ المعرف")
    }
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = Number(amount)
    if (!recipient.trim()) {
      toast.error("أدخل معرّف المستلم")
      return
    }
    if (recipient.trim() === identity.id) {
      toast.error("لا يمكنك تحويل التدفق إلى نفسك")
      return
    }
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("أدخل قيمة صحيحة")
      return
    }
    if (value > balance) {
      toast.error("رصيد غير كافٍ")
      return
    }
    setSending(true)
    try {
      await flowEconomy.transfer(
        identity.id,
        recipient.trim(),
        value,
        note.trim() || "تحويل من المحفظة",
      )
      toast.success(`تم تحويل ${value} تدفق`)
      setRecipient("")
      setAmount("")
      setNote("")
      refresh()
    } catch (err) {
      toast.error("فشل التحويل", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-full p-4 md:p-6 bg-[#080c14]">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header card */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl bg-gradient-to-br from-amber-500/10 via-[#0d1117] to-[#0d1117] border border-amber-500/20 p-6"
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <div className="flex items-center gap-2 text-amber-400 text-sm mb-2">
                <WalletIcon className="w-4 h-4" />
                <span>محفظة Flow</span>
              </div>
              <div className="text-4xl md:text-5xl font-bold text-white font-mono">
                {balance.toLocaleString("ar-EG")}
                <span className="text-base text-amber-400 font-normal mr-2">
                  تدفق
                </span>
              </div>
            </div>
            <Coins className="w-12 h-12 text-amber-400/40" />
          </div>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20">
              <div className="text-xs text-emerald-400 mb-1">إجمالي المكتسب</div>
              <div className="text-lg font-mono text-white">
                +{aggregated.earned.toLocaleString("ar-EG")}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/20">
              <div className="text-xs text-rose-400 mb-1">إجمالي المُنفَق</div>
              <div className="text-lg font-mono text-white">
                -{aggregated.spent.toLocaleString("ar-EG")}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleCopyId}
              className="flex items-center gap-2 text-xs text-slate-300 px-3 py-2 rounded-lg bg-[#16162a] border border-[#2d2d5a] hover:border-amber-500/40 transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="font-mono">{identity.id.slice(0, 12)}…{identity.id.slice(-6)}</span>
            </button>
            <span className="text-xs text-slate-500">
              شارك هذا المعرّف لاستلام تحويلات Flow
            </span>
          </div>
        </motion.div>

        {/* Send form */}
        <motion.form
          onSubmit={handleSend}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="rounded-2xl bg-[#0d1117] border border-[#1e293b] p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-slate-200">
            <Send className="w-4 h-4 text-amber-400" />
            <h3 className="font-medium">إرسال Flow</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="معرّف المستلم"
              className="md:col-span-2 px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-amber-500/50 focus:outline-none text-white text-sm font-mono"
            />
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              type="number"
              min="1"
              step="1"
              placeholder="الكمية"
              className="px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-amber-500/50 focus:outline-none text-white text-sm"
            />
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="ملاحظة (اختيارية)"
            className="w-full px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-amber-500/50 focus:outline-none text-white text-sm"
          />
          <button
            type="submit"
            disabled={sending}
            className="w-full md:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 text-slate-900 font-medium text-sm hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            إرسال
          </button>
        </motion.form>

        {/* Transactions */}
        <div className="rounded-2xl bg-[#0d1117] border border-[#1e293b] overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-[#1e293b]">
            <div className="flex items-center gap-2 text-slate-200">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h3 className="font-medium">سجل المعاملات</h3>
              <span className="text-xs text-slate-500">
                ({transactions.length})
              </span>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <button
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-2 py-1 rounded bg-[#16162a] border border-[#2d2d5a] disabled:opacity-30"
                >
                  السابق
                </button>
                <span>
                  {page + 1} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="px-2 py-1 rounded bg-[#16162a] border border-[#2d2d5a] disabled:opacity-30"
                >
                  التالي
                </button>
              </div>
            )}
          </div>
          {visibleTx.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-sm">
              لا توجد معاملات بعد. عند استخدام تطبيقات StarNet ستظهر هنا.
            </div>
          ) : (
            <ul className="divide-y divide-[#1e293b]">
              {visibleTx.map((tx) => {
                const isIncoming =
                  tx.type === "grant" ||
                  (tx.type === "transfer" && tx.toId === identity.id)
                return (
                  <li
                    key={tx.id}
                    className="flex items-center gap-3 p-4 hover:bg-[#0a0e16]/40 transition-colors"
                  >
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center ${
                        isIncoming
                          ? "bg-emerald-500/10 border border-emerald-500/20"
                          : "bg-rose-500/10 border border-rose-500/20"
                      }`}
                    >
                      {isIncoming ? (
                        <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4 text-rose-400" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white truncate">
                        {txDescription(tx)}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>{formatTime(tx.timestamp)}</span>
                        {tx.type === "transfer" && (
                          <span className="font-mono truncate">
                            {isIncoming ? "من" : "إلى"}{" "}
                            {(isIncoming ? tx.fromId : tx.toId)?.slice(0, 10)}…
                          </span>
                        )}
                      </div>
                    </div>
                    <div
                      className={`text-sm font-mono ${
                        isIncoming ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {isIncoming ? "+" : "-"}
                      {tx.amount.toLocaleString("ar-EG")}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
