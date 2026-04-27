"use client"

import { useState, useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import Dashboard from "./dashboard"
import SearchResults from "./search-results"
import MessagingApp from "./messaging/messaging-app"
import { Web2Viewer } from "./web2-viewer"
import { CreatorSanctum } from "@/components/creator/CreatorSanctum"
import VpnPanel from "./vpn/vpn-panel"
import SiteViewer from "./sites/site-viewer"
import WalletPage from "./wallet/wallet-page"
import CommunityPage from "./community/community-page"
import GovernancePage from "./governance/governance-page"
import StoragePage from "./storage/storage-page"
import DeveloperPortal from "@/pages/DeveloperPortal"
import { isSgnSiteUrl } from "@/lib/starnet/sites/site-resolver"
import type { LiquidIdentityData, FlowTransaction } from "@/lib/starnet/core"

interface BrowserContentProps {
  url: string
  identity: LiquidIdentityData
  transactions: FlowTransaction[]
  onNavigate: (url: string) => void
  onOpenAppStore?: () => void
}

export default function BrowserContent({ url, identity, transactions, onNavigate, onOpenAppStore }: BrowserContentProps) {
  const [contentType, setContentType] = useState<
    | "home"
    | "search"
    | "web"
    | "app"
    | "messages"
    | "browser"
    | "creator"
    | "vpn"
    | "developer"
    | "site"
    | "wallet"
    | "community"
    | "governance"
    | "storage"
  >("home")
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    setIsLoading(true)
    const t = setTimeout(() => {
      if (url.startsWith("sgn://home") || url === "sgn://home") {
        setContentType("home")
      } else if (url.startsWith("sgn://search")) {
        setContentType("search")
      } else if (url.startsWith("sgn://messages")) {
        setContentType("messages")
      } else if (url.startsWith("sgn://creator")) {
        setContentType("creator")
      } else if (url.startsWith("sgn://vpn")) {
        setContentType("vpn")
      } else if (url.startsWith("sgn://developer") || url.startsWith("sgn://sites")) {
        setContentType("developer")
      } else if (url.startsWith("sgn://apps")) {
        onOpenAppStore?.()
        setContentType("home")
      } else if (url.startsWith("sgn://browser")) {
        setContentType("browser")
      } else if (url.startsWith("sgn://wallet")) {
        setContentType("wallet")
      } else if (url.startsWith("sgn://community")) {
        setContentType("community")
      } else if (url.startsWith("sgn://governance")) {
        setContentType("governance")
      } else if (url.startsWith("sgn://storage")) {
        setContentType("storage")
      } else if (url.startsWith("sgn://app/")) {
        setContentType("app")
      } else if (isSgnSiteUrl(url)) {
        setContentType("site")
      } else if (url.startsWith("http://") || url.startsWith("https://")) {
        setContentType("web")
      } else {
        setContentType("home")
      }
      setIsLoading(false)
    }, 250)
    return () => clearTimeout(t)
  }, [url, onOpenAppStore])

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
          className="w-12 h-12 rounded-full border-2 border-teal-500 border-t-transparent"
        />
      </div>
    )
  }

  return (
    <AnimatePresence mode="wait">
      {contentType === "home" && (
        <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Dashboard identity={identity} transactions={transactions} onNavigate={onNavigate} />
        </motion.div>
      )}

      {contentType === "search" && (
        <motion.div key="search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <SearchResults
            query={new URLSearchParams(url.split("?")[1]).get("q") || ""}
            identity={identity}
            onNavigate={onNavigate}
          />
        </motion.div>
      )}

      {contentType === "messages" && (
        <motion.div
          key="messages"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="h-[calc(100vh-8rem)]"
        >
          <MessagingApp identity={identity} />
        </motion.div>
      )}

      {contentType === "browser" && (
        <motion.div
          key="browser"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="h-[calc(100vh-8rem)]"
        >
          <Web2Viewer initialUrl="" identity={identity} onNavigate={onNavigate} />
        </motion.div>
      )}

      {contentType === "vpn" && (
        <motion.div
          key="vpn"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <VpnPanel />
        </motion.div>
      )}

      {contentType === "developer" && (
        <motion.div
          key="developer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <DeveloperPortal identity={identity} onNavigate={onNavigate} />
        </motion.div>
      )}

      {contentType === "site" && (
        <motion.div
          key={`site-${url}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="h-[calc(100vh-8rem)] relative"
        >
          <SiteViewer url={url} identityId={identity.id} onNavigate={onNavigate} />
        </motion.div>
      )}

      {contentType === "wallet" && (
        <motion.div
          key="wallet"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <WalletPage identity={identity} />
        </motion.div>
      )}

      {contentType === "community" && (
        <motion.div
          key="community"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <CommunityPage identity={identity} />
        </motion.div>
      )}

      {contentType === "governance" && (
        <motion.div
          key="governance"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <GovernancePage identity={identity} />
        </motion.div>
      )}

      {contentType === "storage" && (
        <motion.div
          key="storage"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <StoragePage identity={identity} />
        </motion.div>
      )}

      {contentType === "creator" && (
        <motion.div
          key="creator"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="min-h-[calc(100vh-8rem)]"
        >
          <CreatorSanctum />
        </motion.div>
      )}

      {contentType === "web" && (
        <motion.div
          key="web"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="h-[calc(100vh-8rem)]"
        >
          <Web2Viewer initialUrl={url} identity={identity} onNavigate={onNavigate} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
