/**
 * Desktop hero button for FlowVPN — animated shimmer + status dot,
 * exit-country flag when connected, spinner during build/rotate.
 */

import { motion } from "framer-motion"
import { Loader2, Lock } from "lucide-react"
import type { CircuitStats } from "@/lib/starnet/vpn/flow-vpn"

interface VpnButtonProps {
  vpnStats: CircuitStats
  vpnActive: boolean
  vpnBuilding: boolean
  onVpnPage: boolean
  onClick: () => void
}

export function VpnButton({
  vpnStats,
  vpnActive,
  vpnBuilding,
  onVpnPage,
  onClick,
}: VpnButtonProps) {
  const exitHop = vpnStats.hops.find((h) => h.role === "exit")

  return (
    <motion.button
      onClick={onClick}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      className={`relative flex items-center gap-2 h-9 pl-2.5 pr-3 rounded-xl border overflow-hidden transition-colors duration-300 ${
        onVpnPage
          ? "bg-violet-500/20 border-violet-400/60 text-violet-100"
          : vpnActive
            ? "bg-gradient-to-r from-violet-500/15 via-fuchsia-500/10 to-violet-500/15 border-violet-400/40 text-violet-200 hover:border-violet-300/70"
            : "bg-[#0d1117] border-[#1e293b]/70 text-slate-300 hover:border-violet-500/40 hover:text-violet-200"
      }`}
      title={
        vpnActive
          ? `FlowVPN — ${vpnStats.exitCountry ?? ""}`
          : "FlowVPN — اضغط للفتح"
      }
    >
      {vpnActive && (
        <motion.span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-r from-violet-500/0 via-violet-400/20 to-violet-500/0"
          animate={{ x: ["-100%", "100%"] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
        />
      )}
      <span className="relative flex items-center justify-center w-5 h-5">
        <Lock
          className={`w-4 h-4 transition-all ${
            vpnActive ? "drop-shadow-[0_0_6px_rgba(167,139,250,0.9)]" : ""
          }`}
        />
        {vpnActive && (
          <motion.span
            aria-hidden
            className="absolute -inset-1 rounded-full border border-violet-300/50"
            animate={{ scale: [1, 1.6, 1], opacity: [0.6, 0, 0.6] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
          />
        )}
      </span>
      <span className="relative text-[11px] font-bold tracking-wider">FlowVPN</span>
      {vpnActive && exitHop && (
        <span className="relative text-base leading-none" aria-hidden>
          {exitHop.flag}
        </span>
      )}
      {vpnBuilding && !vpnActive && (
        <Loader2 className="relative w-3.5 h-3.5 animate-spin text-violet-300" />
      )}
      <span
        className={`relative w-1.5 h-1.5 rounded-full ${
          vpnActive
            ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse"
            : vpnBuilding
              ? "bg-amber-400 animate-pulse"
              : "bg-slate-500"
        }`}
      />
    </motion.button>
  )
}
