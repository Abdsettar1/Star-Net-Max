"use client"

/**
 * ═══════════════════════════════════════════════════════════════
 * Browser Chrome — outer shell wrapping the active page
 * ═══════════════════════════════════════════════════════════════
 *
 * Renders the desktop title bar, tab strip, navigation toolbar,
 * URL bar, FlowVPN hero button, security popup, overflow menu,
 * and status bar around `children`. State (tabs, history, URL,
 * VPN snapshot) lives here and is passed down to small, mostly
 * presentational sub-components in `./browser-chrome/`.
 */

import type React from "react"
import { useEffect, useRef, useState } from "react"

import { AnimatePresence, motion } from "framer-motion"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Download,
  Home,
  Lock,
  Menu,
  MoreVertical,
  RefreshCw,
  Shield,
  Star,
  Zap,
} from "lucide-react"

import { flowVpn, type CircuitStats } from "@/lib/starnet/vpn/flow-vpn"

import { OverflowMenu } from "./browser-chrome/overflow-menu"
import { SecurityPopup } from "./browser-chrome/security-popup"
import { StatusBar } from "./browser-chrome/status-bar"
import { TabsBar } from "./browser-chrome/tabs-bar"
import { TitleBar } from "./browser-chrome/title-bar"
import { VpnButton } from "./browser-chrome/vpn-button"
import type { SecurityInfo, Tab } from "./browser-chrome/types"

interface BrowserChromeProps {
  children: React.ReactNode
  identity: { id: string; flowBalance: number }
  onNavigate?: (url: string) => void
  currentUrl?: string
}

const HOME_URL = "sgn://home"
const NAV_LOAD_DELAY_MS = 800
const REFRESH_DELAY_MS = 500

const tryHostname = (url: string, fallback = "StarNet"): string => {
  try {
    return new URL(url).hostname
  } catch {
    return fallback
  }
}

const titleFor = (url: string): string =>
  url.startsWith("sgn://") ? "StarNet" : tryHostname(url)

export default function BrowserChrome({
  children,
  identity,
  onNavigate,
  currentUrl,
}: BrowserChromeProps) {
  const [tabs, setTabs] = useState<Tab[]>([
    {
      id: "1",
      title: "StarNet",
      url: HOME_URL,
      isLoading: false,
      isSecure: true,
      content: "home",
    },
  ])
  const [activeTabId, setActiveTabId] = useState("1")
  const [urlInput, setUrlInput] = useState(HOME_URL)
  const [isUrlFocused, setIsUrlFocused] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [securityInfo, setSecurityInfo] = useState<SecurityInfo>({
    show: false,
    type: "secure",
  })
  const [history, setHistory] = useState<string[]>([HOME_URL])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [vpnStats, setVpnStats] = useState<CircuitStats>(() => flowVpn.getStats())
  const urlInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => flowVpn.subscribe(setVpnStats), [])

  const activeTab = tabs.find((t) => t.id === activeTabId)
  const vpnActive =
    vpnStats.state === "ready" || vpnStats.state === "rotating"
  const vpnBuilding =
    vpnStats.state === "building" || vpnStats.state === "rotating"
  const onVpnPage = activeTab?.url.startsWith("sgn://vpn") ?? false

  // Keep the active tab synced with an externally-driven `currentUrl`.
  useEffect(() => {
    if (currentUrl && currentUrl !== activeTab?.url) {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId
            ? {
                ...tab,
                url: currentUrl,
                title: titleFor(currentUrl),
                isSecure: currentUrl.startsWith("sgn://"),
                content: currentUrl.startsWith("sgn://") ? "home" : "web",
              }
            : tab,
        ),
      )
      setUrlInput(currentUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUrl])

  // ============================================
  // NAVIGATION HANDLERS
  // ============================================

  const handleNavigate = (raw: string) => {
    if (!raw) return

    let processedUrl = raw
    if (!raw.startsWith("sgn://") && !raw.startsWith("http")) {
      processedUrl =
        raw.includes(".") && !raw.includes(" ")
          ? `https://${raw}`
          : `sgn://search?q=${encodeURIComponent(raw)}`
    }

    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId
          ? {
              ...tab,
              url: processedUrl,
              isLoading: true,
              title: titleFor(processedUrl),
              isSecure: processedUrl.startsWith("sgn://"),
              content: processedUrl.startsWith("sgn://") ? "home" : "web",
            }
          : tab,
      ),
    )

    setUrlInput(processedUrl)
    setHistory((prev) => [...prev.slice(0, historyIndex + 1), processedUrl])
    setHistoryIndex((prev) => prev + 1)

    setTimeout(() => {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId ? { ...tab, isLoading: false } : tab,
        ),
      )
    }, NAV_LOAD_DELAY_MS)

    onNavigate?.(processedUrl)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleNavigate(urlInput)
      urlInputRef.current?.blur()
    }
  }

  const goBack = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1
      setHistoryIndex(newIndex)
      const newUrl = history[newIndex]
      setUrlInput(newUrl)
      onNavigate?.(newUrl)
    }
  }

  const goForward = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1
      setHistoryIndex(newIndex)
      const newUrl = history[newIndex]
      setUrlInput(newUrl)
      onNavigate?.(newUrl)
    }
  }

  const refresh = () => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId ? { ...tab, isLoading: true } : tab,
      ),
    )
    setTimeout(() => {
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId ? { ...tab, isLoading: false } : tab,
        ),
      )
    }, REFRESH_DELAY_MS)
  }

  // ============================================
  // TAB HANDLERS
  // ============================================

  const addTab = () => {
    const newTab: Tab = {
      id: Date.now().toString(),
      title: "New Tab",
      url: HOME_URL,
      isLoading: false,
      isSecure: true,
      content: "home",
    }
    setTabs((prev) => [...prev, newTab])
    setActiveTabId(newTab.id)
    setUrlInput(HOME_URL)
  }

  const closeTab = (tabId: string) => {
    if (tabs.length === 1) return
    const newTabs = tabs.filter((t) => t.id !== tabId)
    setTabs(newTabs)
    if (activeTabId === tabId) {
      setActiveTabId(newTabs[newTabs.length - 1].id)
    }
  }

  const selectTab = (tab: Tab) => {
    setActiveTabId(tab.id)
    setUrlInput(tab.url)
  }

  // ============================================
  // SECURITY ICON
  // ============================================

  const securityIcon = !activeTab ? null : activeTab.url.startsWith("sgn://") ? (
    <Shield className="w-4 h-4 text-teal-400" />
  ) : activeTab.url.startsWith("https://") ? (
    <Lock className="w-4 h-4 text-teal-400" />
  ) : (
    <AlertTriangle className="w-4 h-4 text-amber-400" />
  )

  return (
    <div className="h-screen flex flex-col bg-[#080c14] text-white overflow-hidden">
      <TitleBar flowBalance={identity.flowBalance} />

      <TabsBar
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
        onAddTab={addTab}
      />

      {/* Toolbar — mobile menu button + nav buttons + URL bar + actions */}
      <div className="h-14 md:h-14 bg-[#0a0f18] flex items-center gap-2 md:gap-3 px-2 md:px-4 border-b border-[#1e293b]/50">
        <button
          onClick={() => setShowMenu(!showMenu)}
          className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors md:hidden"
        >
          <Menu className="w-5 h-5 text-slate-400" />
        </button>

        <div className="hidden md:flex items-center gap-1">
          <button
            onClick={goBack}
            disabled={historyIndex === 0}
            className="p-2 rounded-lg hover:bg-[#0d1117] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </button>
          <button
            onClick={goForward}
            disabled={historyIndex >= history.length - 1}
            className="p-2 rounded-lg hover:bg-[#0d1117] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ArrowRight className="w-4 h-4 text-slate-400" />
          </button>
          <button
            onClick={refresh}
            className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors"
          >
            <RefreshCw
              className={`w-4 h-4 text-slate-400 ${
                activeTab?.isLoading ? "animate-spin" : ""
              }`}
            />
          </button>
          <button
            onClick={() => handleNavigate(HOME_URL)}
            className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors"
          >
            <Home className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        <div
          className={`flex-1 flex items-center gap-2 px-3 md:px-4 py-2 md:py-2 rounded-xl transition-all ${
            isUrlFocused
              ? "bg-[#0d1117] ring-2 ring-teal-500/40 border border-teal-500/30"
              : "bg-[#0d1117] border border-[#1e293b]/50 hover:border-[#1e293b]"
          }`}
        >
          <button
            onClick={() =>
              setSecurityInfo({ show: !securityInfo.show, type: "secure" })
            }
            className="flex-shrink-0"
          >
            {securityIcon}
          </button>
          <input
            ref={urlInputRef}
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onFocus={() => {
              setIsUrlFocused(true)
              urlInputRef.current?.select()
            }}
            onBlur={() => setIsUrlFocused(false)}
            onKeyDown={handleKeyDown}
            placeholder="ابحث أو أدخل عنوان"
            className="flex-1 bg-transparent text-sm text-slate-200 placeholder-slate-600 outline-none font-mono min-w-0"
            dir="rtl"
          />
          {activeTab?.url.startsWith("sgn://") && (
            <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-full bg-teal-500/10 border border-teal-500/20">
              <CheckCircle className="w-3 h-3 text-teal-400" />
              <span className="text-[10px] text-teal-400 font-semibold tracking-wide">
                آمن
              </span>
            </div>
          )}
        </div>

        {/* Mobile FlowVPN button — compact lock-only variant. */}
        <button
          onClick={() => handleNavigate("sgn://vpn")}
          className={`flex md:hidden items-center justify-center w-9 h-9 rounded-lg border transition-all ${
            vpnActive
              ? "bg-violet-500/15 border-violet-400/40 text-violet-300"
              : "bg-[#0d1117] border-[#1e293b]/50 text-slate-400"
          }`}
          aria-label="FlowVPN"
        >
          <Lock
            className={`w-4 h-4 ${
              vpnActive ? "drop-shadow-[0_0_6px_rgba(167,139,250,0.8)]" : ""
            }`}
          />
        </button>

        {/* Mobile flow balance pill. */}
        <div className="flex md:hidden items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#0d1117] border border-[#1e293b]/50">
          <Zap className="w-3.5 h-3.5 text-teal-400" />
          <span className="text-xs font-mono text-teal-300">
            {identity.flowBalance}
          </span>
        </div>

        {/* Desktop right-side actions */}
        <div className="hidden md:flex items-center gap-1">
          <VpnButton
            vpnStats={vpnStats}
            vpnActive={vpnActive}
            vpnBuilding={vpnBuilding}
            onVpnPage={onVpnPage}
            onClick={() => handleNavigate("sgn://vpn")}
          />
          <div className="w-px h-5 bg-[#1e293b] mx-1" />
          <button className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors">
            <Star className="w-4 h-4 text-slate-400" />
          </button>
          <button className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors">
            <Download className="w-4 h-4 text-slate-400" />
          </button>
          <div className="w-px h-5 bg-[#1e293b] mx-1" />
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="p-2 rounded-lg hover:bg-[#0d1117] transition-colors"
          >
            <MoreVertical className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      </div>

      <AnimatePresence>{securityInfo.show && <SecurityPopup />}</AnimatePresence>

      <AnimatePresence>
        {showMenu && (
          <OverflowMenu
            historyIndex={historyIndex}
            historyLength={history.length}
            onClose={() => setShowMenu(false)}
            onBack={goBack}
            onForward={goForward}
            onRefresh={refresh}
            onHome={() => handleNavigate(HOME_URL)}
            onAddTab={addTab}
          />
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 overflow-auto bg-[#080c14]">{children}</div>

      <StatusBar />
    </div>
  )
}

export type { Tab } from "./browser-chrome/types"
