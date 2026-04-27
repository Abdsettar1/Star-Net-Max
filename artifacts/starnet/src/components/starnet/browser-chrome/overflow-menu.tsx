/**
 * Right-aligned overflow dropdown — mobile-only navigation row at top,
 * then a list of common actions (new tab, history, bookmarks, …).
 *
 * Renders only when `show` is true; the parent owns AnimatePresence so
 * the fade-out animation runs on dismiss.
 */

import type { ComponentType } from "react"
import { motion } from "framer-motion"
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Download,
  Eye,
  History,
  Home,
  Plus,
  RefreshCw,
  Settings,
  Shield,
} from "lucide-react"

interface OverflowMenuProps {
  historyIndex: number
  historyLength: number
  onClose: () => void
  onBack: () => void
  onForward: () => void
  onRefresh: () => void
  onHome: () => void
  onAddTab: () => void
}

type MenuItem =
  | { divider: true }
  | { icon: ComponentType<{ className?: string }>; label: string; action?: () => void }

export function OverflowMenu({
  historyIndex,
  historyLength,
  onClose,
  onBack,
  onForward,
  onRefresh,
  onHome,
  onAddTab,
}: OverflowMenuProps) {
  const items: MenuItem[] = [
    { icon: Plus, label: "علامة تبويب جديدة", action: onAddTab },
    { icon: History, label: "السجل" },
    { icon: Bookmark, label: "المفضلة" },
    { icon: Download, label: "التنزيلات" },
    { divider: true },
    { icon: Eye, label: "وضع الخصوصية" },
    { icon: Shield, label: "إعدادات الأمان" },
    { divider: true },
    { icon: Settings, label: "الإعدادات" },
  ]

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="absolute top-20 md:top-32 right-2 md:right-4 z-50 w-64 py-2 rounded-xl bg-[#0d1117] border border-[#1e293b] shadow-2xl shadow-black/50"
      >
        {/* Mobile-only inline navigation row. */}
        <div className="md:hidden px-3 pb-2 mb-2 border-b border-[#1e293b]">
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => {
                onBack()
                onClose()
              }}
              disabled={historyIndex === 0}
              className="flex-1 p-2 rounded-lg bg-[#161b22] disabled:opacity-30"
            >
              <ArrowLeft className="w-4 h-4 text-slate-400 mx-auto" />
            </button>
            <button
              onClick={() => {
                onForward()
                onClose()
              }}
              disabled={historyIndex >= historyLength - 1}
              className="flex-1 p-2 rounded-lg bg-[#161b22] disabled:opacity-30"
            >
              <ArrowRight className="w-4 h-4 text-slate-400 mx-auto" />
            </button>
            <button
              onClick={() => {
                onRefresh()
                onClose()
              }}
              className="flex-1 p-2 rounded-lg bg-[#161b22]"
            >
              <RefreshCw className="w-4 h-4 text-slate-400 mx-auto" />
            </button>
            <button
              onClick={() => {
                onHome()
                onClose()
              }}
              className="flex-1 p-2 rounded-lg bg-[#161b22]"
            >
              <Home className="w-4 h-4 text-slate-400 mx-auto" />
            </button>
          </div>
        </div>
        {items.map((item, i) =>
          "divider" in item ? (
            <div key={`d-${i}`} className="my-1 border-t border-[#1e293b]" />
          ) : (
            <button
              key={item.label}
              onClick={() => {
                item.action?.()
                onClose()
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-[#161b22] transition-colors"
            >
              <div className="flex items-center gap-3">
                <item.icon className="w-4 h-4 text-slate-500" />
                <span className="text-sm text-slate-200">{item.label}</span>
              </div>
            </button>
          ),
        )}
      </motion.div>
    </>
  )
}
