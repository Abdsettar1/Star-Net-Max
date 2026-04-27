"use client"

import { motion } from "framer-motion"
import { Shield, Globe, Server, Lock } from "lucide-react"
import type { CircuitStats } from "@/lib/starnet/vpn/flow-vpn"

interface CircuitVisualizerProps {
  stats: CircuitStats
}

const ROLE_META = {
  guard: { Icon: Shield, label: "البوابة", color: "#22d3ee", glow: "rgba(34,211,238,0.45)" },
  middle: { Icon: Server, label: "الوسيط", color: "#a78bfa", glow: "rgba(167,139,250,0.45)" },
  exit: { Icon: Globe, label: "المخرج", color: "#34d399", glow: "rgba(52,211,153,0.45)" },
} as const

export default function CircuitVisualizer({ stats }: CircuitVisualizerProps) {
  const isReady = stats.state === "ready" || stats.state === "rotating"
  const hops = stats.hops.length === 3 ? stats.hops : null

  return (
    <div className="relative w-full rounded-2xl border border-[#1f2937] bg-gradient-to-br from-[#0a0e1a] via-[#0d0d1a] to-[#0a0e1a] p-6 overflow-hidden">
      {/* Ambient glow */}
      <div
        className="absolute inset-0 pointer-events-none opacity-60"
        style={{
          background:
            "radial-gradient(circle at 20% 50%, rgba(34,211,238,0.08), transparent 40%), radial-gradient(circle at 50% 50%, rgba(167,139,250,0.08), transparent 40%), radial-gradient(circle at 80% 50%, rgba(52,211,153,0.08), transparent 40%)",
        }}
      />

      <div className="relative flex items-center justify-between gap-2 md:gap-4 min-h-[220px]" dir="ltr">
        {/* Client */}
        <ClientNode active={isReady} />

        {/* Hops with connectors between */}
        {hops ? (
          hops.map((hop, idx) => (
            <div key={hop.fingerprint + idx} className="flex items-center gap-2 md:gap-4 flex-1">
              <Connector active={isReady} delay={idx * 0.4} />
              <HopNode hop={hop} active={isReady} delay={idx * 0.15} />
            </div>
          ))
        ) : (
          <>
            <PlaceholderHop role="guard" />
            <PlaceholderHop role="middle" />
            <PlaceholderHop role="exit" />
          </>
        )}

        {/* Connector + Internet */}
        <Connector active={isReady} delay={1.6} />
        <InternetNode active={isReady} exitIp={stats.exitIp} />
      </div>

      {/* Status caption */}
      <div className="relative mt-6 flex items-center justify-center gap-3 text-xs font-mono text-[#7280a0]">
        <Lock className="w-3.5 h-3.5 text-emerald-400" />
        <span>
          ثلاث طبقات تشفير AES-256-GCM مغلَّفة بمفاتيح RSA-OAEP لكل قفزة — لا قفزة تعرف أكثر من جارها
        </span>
      </div>
    </div>
  )
}

function ClientNode({ active }: { active: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 z-10">
      <motion.div
        animate={active ? { boxShadow: ["0 0 0 0 rgba(167,139,250,0.5)", "0 0 0 14px rgba(167,139,250,0)"] } : {}}
        transition={{ duration: 1.6, repeat: Infinity }}
        className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-gradient-to-br from-violet-600/30 to-purple-600/20 border border-violet-500/40 flex items-center justify-center"
      >
        <Lock className="w-6 md:w-7 h-6 md:h-7 text-violet-300" />
      </motion.div>
      <span className="text-[10px] md:text-xs font-mono text-violet-300">YOU</span>
    </div>
  )
}

function HopNode({
  hop,
  active,
  delay,
}: {
  hop: CircuitStats["hops"][number]
  active: boolean
  delay: number
}) {
  const meta = ROLE_META[hop.role]
  const Icon = meta.Icon
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="flex flex-col items-center gap-2 z-10 min-w-0"
    >
      <motion.div
        animate={active ? { boxShadow: [`0 0 0 0 ${meta.glow}`, `0 0 0 12px transparent`] } : {}}
        transition={{ duration: 2.2, repeat: Infinity, delay: delay * 0.3 }}
        className="relative w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-[#0a0e1a] border-2 flex items-center justify-center"
        style={{ borderColor: `${meta.color}55` }}
      >
        <Icon className="w-6 md:w-7 h-6 md:h-7" style={{ color: meta.color }} />
        <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-md text-[9px] font-mono bg-[#0a0e1a] border border-[#1f2937] text-[#7280a0]">
          {hop.index + 1}
        </span>
      </motion.div>
      <div className="text-center min-w-0">
        <div className="flex items-center gap-1 justify-center">
          <span className="text-base">{hop.flag}</span>
          <span className="text-[10px] md:text-xs font-mono truncate" style={{ color: meta.color }}>
            {hop.country}
          </span>
        </div>
        <div className="text-[9px] font-mono text-[#55557a] truncate" title={hop.fingerprint}>
          {hop.fingerprint.slice(0, 10)}…
        </div>
      </div>
    </motion.div>
  )
}

function PlaceholderHop({ role }: { role: keyof typeof ROLE_META }) {
  const meta = ROLE_META[role]
  return (
    <div className="flex items-center gap-2 md:gap-4 flex-1">
      <Connector active={false} delay={0} />
      <div className="flex flex-col items-center gap-2 z-10 min-w-0">
        <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-[#0a0e1a] border border-dashed border-[#1f2937] flex items-center justify-center opacity-40">
          <meta.Icon className="w-6 md:w-7 h-6 md:h-7" style={{ color: meta.color }} />
        </div>
        <span className="text-[10px] md:text-xs font-mono text-[#55557a]">—</span>
      </div>
    </div>
  )
}

function InternetNode({ active, exitIp }: { active: boolean; exitIp: string | null }) {
  return (
    <div className="flex flex-col items-center gap-2 z-10">
      <div
        className={`w-14 h-14 md:w-16 md:h-16 rounded-2xl flex items-center justify-center border ${
          active ? "border-emerald-500/40 bg-emerald-500/10" : "border-[#1f2937] bg-[#0a0e1a]"
        }`}
      >
        <Globe className={`w-6 md:w-7 h-6 md:h-7 ${active ? "text-emerald-300" : "text-[#55557a]"}`} />
      </div>
      <span className="text-[10px] md:text-xs font-mono text-emerald-400">{exitIp ?? "—.—.—.—"}</span>
    </div>
  )
}

function Connector({ active, delay }: { active: boolean; delay: number }) {
  return (
    <div className="relative flex-1 h-0.5 bg-[#1f2937] rounded-full overflow-hidden min-w-[20px]">
      {active && (
        <motion.div
          initial={{ x: "-100%" }}
          animate={{ x: "200%" }}
          transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut", delay }}
          className="absolute top-0 left-0 h-full w-1/3 bg-gradient-to-r from-transparent via-cyan-400 to-transparent"
        />
      )}
    </div>
  )
}
