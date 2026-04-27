"use client"

import { useState, useEffect } from "react"
import { Shield, Zap, Bell, Settings, Menu, Lock } from "lucide-react"
import type { LiquidIdentityData } from "@/lib/starnet/core"
import { flowVpn, type CircuitStats } from "@/lib/starnet/vpn/flow-vpn"
import SettingsPanel from "./settings-panel"

interface HeaderProps {
  identity: LiquidIdentityData
  balance: number
}

export default function Header({ identity, balance }: HeaderProps) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [vpnStats, setVpnStats] = useState<CircuitStats>(() => flowVpn.getStats())

  useEffect(() => flowVpn.subscribe(setVpnStats), [])

  const vpnActive = vpnStats.state === "ready" || vpnStats.state === "rotating"

  return (
    <>
      <header className="sticky top-0 z-50 bg-[#0d0d1a]/95 backdrop-blur-md border-b border-[#2d2d5a]">
        {/* ∞ Infinity Power Bar — symbol of unlimited strength (green ⇄ violet) */}
        <div className="relative w-full flex items-center justify-center pointer-events-none select-none py-1.5">
          <div
            aria-label="Infinite Power"
            title="Infinite Power · ∞"
            className="relative flex items-center gap-2"
          >
            {/* Outer halo glow */}
            <span
              aria-hidden
              className="absolute inset-0 -inset-x-6 blur-2xl opacity-60 bg-[radial-gradient(ellipse_at_center,_rgba(16,185,129,0.45),_rgba(139,92,246,0.45)_45%,_transparent_70%)]"
            />
            {/* Left rune */}
            <span className="relative h-px w-10 bg-gradient-to-r from-transparent via-emerald-400/70 to-transparent" />
            {/* The ∞ glyph itself */}
            <span
              className="relative font-extrabold leading-none text-[28px] sm:text-[32px] tracking-tight bg-clip-text text-transparent bg-[linear-gradient(90deg,#34d399_0%,#22d3ee_25%,#a78bfa_55%,#c084fc_80%,#34d399_100%)] [background-size:200%_100%] animate-[infinityShift_6s_linear_infinite] drop-shadow-[0_0_18px_rgba(139,92,246,0.55)]"
              style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
            >
              ∞
            </span>
            {/* Right rune */}
            <span className="relative h-px w-10 bg-gradient-to-r from-transparent via-violet-400/70 to-transparent" />
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 pb-3 pt-1 flex items-center justify-between">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500/20 via-violet-600/20 to-purple-600/20 border border-[#2d2d5a] flex items-center justify-center overflow-hidden">
              <span aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(52,211,153,0.25),transparent_60%)]" />
              <Shield className="relative w-6 h-6 text-violet-300" />
            </div>
            <div className="hidden sm:block">
              <h1 className="font-bold text-white tracking-tight flex items-baseline gap-1.5">
                <span>StarNet</span>
                {/*
                  ∞ wordmark glyph — emerald → violet breathing. Sits on the
                  baseline next to the brand, with a hairline of negative
                  margin so the curves of the symbol visually align with the
                  cap-height of the surrounding letters.
                */}
                <span
                  aria-label="Infinite"
                  title="∞"
                  className="font-extrabold text-[18px] leading-none -mb-px select-none animate-[infinityBreathe_7s_ease-in-out_infinite]"
                  style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
                >
                  ∞
                </span>
              </h1>
              <div className="flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <p className="text-[10px] text-[#7a7aa8] font-mono tracking-[0.2em]">SECURE · ∞</p>
              </div>
            </div>
          </div>

          {/* Center - VPN Status */}
          <div
            className={`hidden md:flex items-center gap-2 px-4 py-2 rounded-full border transition-colors ${
              vpnActive
                ? "bg-emerald-500/10 border-emerald-500/30"
                : "bg-[#16162a] border-[#2d2d5a]"
            }`}
          >
            <Lock className={`w-3.5 h-3.5 ${vpnActive ? "text-emerald-300" : "text-[#55557a]"}`} />
            <div className={`w-2 h-2 rounded-full ${vpnActive ? "bg-emerald-400 animate-pulse" : "bg-[#55557a]"}`} />
            <span className={`text-xs font-mono ${vpnActive ? "text-emerald-200" : "text-[#8888aa]"}`}>
              {vpnActive
                ? `FlowVPN · ${vpnStats.exitCountry ?? ""}`
                : "FlowVPN OFF"}
            </span>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            {/* Flow Balance */}
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500/10 via-violet-600/20 to-purple-600/20 border border-violet-500/20">
              <Zap className="w-4 h-4 text-violet-300" />
              <span className="font-mono text-sm font-bold text-white">{balance}</span>
              <span className="text-[10px] text-violet-300 font-mono">FLOW</span>
            </div>

            {/* Notifications */}
            <button className="relative w-11 h-11 rounded-xl bg-[#16162a] border border-[#2d2d5a] flex items-center justify-center hover:bg-[#1f1f3a] transition-colors">
              <Bell className="w-5 h-5 text-[#8888aa]" />
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-gradient-to-br from-emerald-500 to-violet-600 text-[10px] font-bold flex items-center justify-center text-white">
                3
              </span>
            </button>

            {/* Settings */}
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="w-11 h-11 rounded-xl bg-[#16162a] border border-[#2d2d5a] flex items-center justify-center hover:bg-[#1f1f3a] transition-colors"
            >
              <Settings className="w-5 h-5 text-[#8888aa]" />
            </button>

            {/* Mobile Menu */}
            <button className="md:hidden w-11 h-11 rounded-xl bg-[#16162a] border border-[#2d2d5a] flex items-center justify-center hover:bg-[#1f1f3a] transition-colors">
              <Menu className="w-5 h-5 text-[#8888aa]" />
            </button>
          </div>
        </div>
      </header>

      <SettingsPanel isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} identity={identity} />
    </>
  )
}
