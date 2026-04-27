/**
 * Desktop-only tab strip — renders the tab list with active-state
 * styling, an inline close button per tab, and a trailing add-tab
 * button. Hidden on mobile (`md:flex`).
 */

import { Globe, Loader2, Plus, Shield, X } from "lucide-react"
import type { Tab } from "./types"

interface TabsBarProps {
  tabs: Tab[]
  activeTabId: string
  onSelectTab: (tab: Tab) => void
  onCloseTab: (tabId: string) => void
  onAddTab: () => void
}

export function TabsBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onAddTab,
}: TabsBarProps) {
  return (
    <div className="hidden md:flex h-10 bg-[#0a0f18] items-end px-2 border-b border-[#1e293b]/50">
      <div className="flex items-end gap-1 overflow-x-auto scrollbar-hide">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            onClick={() => onSelectTab(tab)}
            className={`group relative flex items-center gap-2 px-4 py-2 rounded-t-lg cursor-pointer transition-all min-w-[120px] max-w-[200px] ${
              tab.id === activeTabId
                ? "bg-[#0d1117] border-t border-l border-r border-[#1e293b]/70"
                : "bg-transparent hover:bg-[#0d1117]/50"
            }`}
          >
            {tab.isLoading ? (
              <Loader2 className="w-4 h-4 text-teal-400 animate-spin flex-shrink-0" />
            ) : tab.url.startsWith("sgn://") ? (
              <Shield className="w-4 h-4 text-teal-400 flex-shrink-0" />
            ) : (
              <Globe className="w-4 h-4 text-slate-500 flex-shrink-0" />
            )}
            <span className="text-xs truncate flex-1 text-slate-300">
              {tab.title}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation()
                onCloseTab(tab.id)
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[#1e293b] transition-all"
            >
              <X className="w-3 h-3 text-slate-500" />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={onAddTab}
        className="p-2 rounded-lg hover:bg-[#0d1117]/50 transition-colors mb-0.5 ml-1"
      >
        <Plus className="w-4 h-4 text-slate-500" />
      </button>
    </div>
  )
}
