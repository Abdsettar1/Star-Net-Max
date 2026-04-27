"use client"

import { useEffect, useState, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Power, Shield, RefreshCw, Activity, Globe, ChevronDown, AlertTriangle, Zap, Lock, Clock } from "lucide-react"
import { toast } from "sonner"
import CircuitVisualizer from "./circuit-visualizer"
import {
  flowVpn,
  formatBytes,
  formatDuration,
  type CircuitStats,
  type ExitNode,
} from "@/lib/starnet/vpn/flow-vpn"

export default function VpnPanel() {
  const [stats, setStats] = useState<CircuitStats>(() => flowVpn.getStats())
  const [config, setConfig] = useState(() => flowVpn.getConfig())
  const [showCountryPicker, setShowCountryPicker] = useState(false)
  const [busy, setBusy] = useState(false)
  const exitNodes = useMemo<ExitNode[]>(() => flowVpn.listExitNodes(), [])

  useEffect(() => {
    const unsub = flowVpn.subscribe(setStats)
    return unsub
  }, [])

  // Live age tick
  useEffect(() => {
    const t = setInterval(() => setStats((s) => ({ ...s, ageSeconds: s.builtAt ? Math.floor((Date.now() - s.builtAt) / 1000) : 0 })), 1000)
    return () => clearInterval(t)
  }, [])

  const isActive = stats.state === "ready" || stats.state === "rotating"
  const isBuilding = stats.state === "building" || busy

  const handleToggle = async () => {
    setBusy(true)
    try {
      if (isActive) {
        await flowVpn.disconnect()
        toast("تم قطع دائرة FlowVPN", { description: "تدفق الشبكة الآن مباشر بدون توجيه بصلي" })
      } else {
        await flowVpn.connect()
        toast.success("تم بناء دائرة FlowVPN", {
          description: `المخرج: ${flowVpn.getStats().exitCountry ?? "—"}`,
        })
      }
    } catch (e) {
      toast.error("فشل تشغيل الدائرة", {
        description: e instanceof Error ? e.message : "خطأ غير معروف",
      })
    } finally {
      setBusy(false)
    }
  }

  const handleRotate = async () => {
    setBusy(true)
    try {
      await flowVpn.rotateCircuit()
      toast.success("تم تدوير الدائرة", { description: "هويات قفزات جديدة تماماً" })
    } catch (e) {
      toast.error("تعذّر التدوير", { description: e instanceof Error ? e.message : "" })
    } finally {
      setBusy(false)
    }
  }

  const updateCfg = (patch: Parameters<typeof flowVpn.updateConfig>[0]) => {
    flowVpn.updateConfig(patch)
    setConfig(flowVpn.getConfig())
  }

  const selectedExit = config.exitCountryCode
    ? exitNodes.find((n) => n.countryCode === config.exitCountryCode)
    : null

  return (
    <div className="min-h-[calc(100vh-8rem)] px-4 py-6 md:py-10 max-w-5xl mx-auto" dir="rtl">
      {/* ── Header ──────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 mb-6 md:mb-8">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/10 border border-violet-500/20 mb-3">
            <Shield className="w-3.5 h-3.5 text-violet-400" />
            <span className="text-[10px] font-mono tracking-wider text-violet-300">SGN ONION CIRCUIT</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-white mb-2">FlowVPN</h1>
          <p className="text-sm text-[#7280a0] max-w-xl leading-relaxed">
            توجيه بصلي حقيقي عبر ثلاث قفزات — كل طلب مغلَّف بثلاث طبقات من تشفير AES-256-GCM،
            ومفتاح كل طبقة مغلَّف بـ RSA-OAEP لمفتاح القفزة المعنية. لا تعرف أي قفزة المصدر والوجهة معاً.
          </p>
        </div>
        <StatusPill state={stats.state} />
      </div>

      {/* ── Big toggle ──────────────────────────────────────────── */}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <motion.button
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.99 }}
          onClick={handleToggle}
          disabled={isBuilding}
          className={`md:col-span-2 relative overflow-hidden rounded-2xl p-6 border text-right transition-all ${
            isActive
              ? "bg-gradient-to-br from-emerald-600/20 via-teal-600/15 to-cyan-600/10 border-emerald-500/30"
              : "bg-gradient-to-br from-violet-600/15 via-purple-600/10 to-fuchsia-600/10 border-violet-500/30"
          } ${isBuilding ? "opacity-70 cursor-wait" : "cursor-pointer hover:border-opacity-60"}`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center ${
                isActive ? "bg-emerald-500/20" : "bg-violet-500/20"
              }`}
            >
              {isBuilding ? (
                <RefreshCw className="w-7 h-7 text-white animate-spin" />
              ) : (
                <Power className={`w-8 h-8 ${isActive ? "text-emerald-300" : "text-violet-300"}`} />
              )}
            </div>
            <div className="flex-1">
              <div className="text-xl font-bold text-white mb-1">
                {isBuilding
                  ? stats.state === "rotating"
                    ? "جارٍ تدوير الدائرة…"
                    : "جارٍ بناء الدائرة…"
                  : isActive
                  ? "الدائرة نشطة"
                  : "اضغط للاتصال"}
              </div>
              <div className="text-sm text-[#9aa3b8]">
                {isActive
                  ? `${stats.hops.length} قفزات · ${stats.totalLatencyMs}ms · مخرج ${stats.exitCountry}`
                  : "ابدأ توجيه حركتك عبر دائرة بصلية مشفّرة"}
              </div>
            </div>
          </div>

          {/* Pulse ring when active */}
          {isActive && (
            <motion.div
              className="absolute -inset-px rounded-2xl border border-emerald-400/30 pointer-events-none"
              animate={{ opacity: [0.4, 0.1, 0.4] }}
              transition={{ duration: 2.4, repeat: Infinity }}
            />
          )}
        </motion.button>

        <button
          onClick={handleRotate}
          disabled={!isActive || isBuilding}
          className="rounded-2xl p-6 border border-[#1f2937] bg-[#0a0e1a] hover:border-cyan-500/40 hover:bg-[#0d1422] transition-all disabled:opacity-40 disabled:cursor-not-allowed text-right"
        >
          <RefreshCw className="w-6 h-6 text-cyan-400 mb-3" />
          <div className="text-sm font-bold text-white mb-1">تدوير الدائرة</div>
          <div className="text-xs text-[#7280a0]">قفزات جديدة بالكامل، بصمات جديدة</div>
        </button>
      </div>

      {/* ── Circuit visualizer ─────────────────────────────────── */}
      <CircuitVisualizer stats={stats} />

      {/* ── Stats grid ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
        <StatCard icon={Activity} label="إجمالي الطلبات" value={stats.requests.toString()} accent="#a78bfa" />
        <StatCard icon={Zap} label="الصاعد" value={formatBytes(stats.bytesUp)} accent="#22d3ee" />
        <StatCard icon={Zap} label="الهابط" value={formatBytes(stats.bytesDown)} accent="#34d399" />
        <StatCard
          icon={Clock}
          label="عمر الدائرة"
          value={isActive ? formatDuration(stats.ageSeconds) : "—"}
          accent="#f59e0b"
        />
      </div>

      {/* ── Configuration ──────────────────────────────────────── */}
      <div className="mt-6 grid md:grid-cols-2 gap-4">
        {/* Exit country */}
        <div className="rounded-2xl border border-[#1f2937] bg-[#0a0e1a] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="text-sm font-bold text-white mb-0.5">دولة المخرج</div>
              <div className="text-xs text-[#7280a0]">اختر يدوياً أو دع النظام يختار الأقل حملاً</div>
            </div>
            <Globe className="w-5 h-5 text-cyan-400" />
          </div>

          <button
            onClick={() => setShowCountryPicker((s) => !s)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0d1422] border border-[#1f2937] hover:border-cyan-500/40 transition-colors"
          >
            <ChevronDown className={`w-4 h-4 text-[#7280a0] transition-transform ${showCountryPicker ? "rotate-180" : ""}`} />
            <span className="flex items-center gap-2">
              {selectedExit ? (
                <>
                  <span className="text-lg">{selectedExit.flag}</span>
                  <span className="text-sm text-white">{selectedExit.country}</span>
                  <span className="text-xs text-[#7280a0]">— {selectedExit.city}</span>
                </>
              ) : (
                <span className="text-sm text-white">تلقائي · أقل حمل</span>
              )}
            </span>
          </button>

          <AnimatePresence>
            {showCountryPicker && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-3 overflow-hidden"
              >
                <div className="grid grid-cols-1 gap-1 max-h-72 overflow-y-auto pr-1">
                  <CountryRow
                    flag="🌐"
                    country="تلقائي · أقل حمل"
                    city=""
                    selected={!config.exitCountryCode}
                    onClick={() => {
                      updateCfg({ exitCountryCode: null })
                      setShowCountryPicker(false)
                    }}
                  />
                  {exitNodes.map((n) => (
                    <CountryRow
                      key={n.id}
                      flag={n.flag}
                      country={n.country}
                      city={n.city}
                      load={n.load}
                      bandwidth={n.bandwidthMbps}
                      selected={config.exitCountryCode === n.countryCode}
                      onClick={() => {
                        updateCfg({ exitCountryCode: n.countryCode })
                        setShowCountryPicker(false)
                      }}
                    />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Toggles */}
        <div className="rounded-2xl border border-[#1f2937] bg-[#0a0e1a] p-5">
          <div className="text-sm font-bold text-white mb-1">إعدادات الحماية</div>
          <div className="text-xs text-[#7280a0] mb-4">عناصر تحكم متقدّمة في الدائرة</div>

          <ToggleRow
            icon={AlertTriangle}
            iconColor="#f59e0b"
            title="مفتاح القتل (Kill Switch)"
            subtitle="حظر كل حركة Web2 إذا انقطعت الدائرة"
            value={config.killSwitch}
            onToggle={(v) => updateCfg({ killSwitch: v })}
          />
          <ToggleRow
            icon={Zap}
            iconColor="#22d3ee"
            title="تفضيل أقل تأخير"
            subtitle="اختر مخرجاً منخفض الحمل تلقائياً"
            value={config.preferLowLatency}
            onToggle={(v) => updateCfg({ preferLowLatency: v })}
          />

          <div className="mt-3 px-4 py-3 rounded-xl bg-[#0d1422] border border-[#1f2937]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-[#9aa3b8]">تدوير تلقائي كل</span>
              <span className="text-xs font-mono text-cyan-400">{config.rotateEverySec}s</span>
            </div>
            <input
              type="range"
              min={60}
              max={1800}
              step={60}
              value={config.rotateEverySec}
              onChange={(e) => updateCfg({ rotateEverySec: Number(e.target.value) })}
              className="w-full accent-violet-500"
            />
            <div className="flex justify-between text-[10px] text-[#55557a] mt-1 font-mono">
              <span>1m</span>
              <span>30m</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Kill switch warning ─────────────────────────────────── */}
      {!isActive && config.killSwitch && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-6 flex items-start gap-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20"
        >
          <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-amber-200 mb-1">مفتاح القتل مُفعَّل والدائرة غير نشطة</div>
            <div className="text-xs text-amber-200/70 leading-relaxed">
              كل طلبات Web2 محظورة حالياً. اضغط زر الاتصال أعلاه لبناء الدائرة، أو عطّل مفتاح القتل
              مؤقتاً للتصفّح المباشر (غير موصى به).
            </div>
          </div>
        </motion.div>
      )}

      {/* ── Hop fingerprints ────────────────────────────────────── */}
      {isActive && stats.hops.length === 3 && (
        <div className="mt-6 rounded-2xl border border-[#1f2937] bg-[#0a0e1a] p-5">
          <div className="text-sm font-bold text-white mb-3">بصمات الدائرة الحالية</div>
          <div className="space-y-2">
            {stats.hops.map((hop) => (
              <div
                key={hop.fingerprint}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0d1422] border border-[#1f2937]"
              >
                <span className="text-xs font-mono text-[#7280a0]">{hop.latencyMs}ms</span>
                <code className="text-xs font-mono text-cyan-300 truncate flex-1 text-center">
                  {hop.fingerprint}
                </code>
                <span className="flex items-center gap-2">
                  <span className="text-base">{hop.flag}</span>
                  <span className="text-xs text-white">{hop.city}</span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/20">
                  {hop.role.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Subcomponents ─────────────────────────────────────────────
function StatusPill({ state }: { state: CircuitStats["state"] }) {
  const map = {
    idle: { label: "غير نشطة", color: "text-[#7280a0]", bg: "bg-[#1a1a2e]", dot: "bg-[#55557a]" },
    building: { label: "بناء…", color: "text-amber-300", bg: "bg-amber-500/10", dot: "bg-amber-400 animate-pulse" },
    ready: { label: "نشطة", color: "text-emerald-300", bg: "bg-emerald-500/10", dot: "bg-emerald-400 animate-pulse" },
    rotating: { label: "تدوير…", color: "text-cyan-300", bg: "bg-cyan-500/10", dot: "bg-cyan-400 animate-pulse" },
    error: { label: "خطأ", color: "text-rose-300", bg: "bg-rose-500/10", dot: "bg-rose-400" },
  }[state]
  return (
    <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full ${map.bg}`}>
      <span className={`w-2 h-2 rounded-full ${map.dot}`} />
      <span className={`text-xs font-mono ${map.color}`}>{map.label}</span>
    </div>
  )
}

function StatCard({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: typeof Activity
  label: string
  value: string
  accent: string
}) {
  return (
    <div className="rounded-xl border border-[#1f2937] bg-[#0a0e1a] p-4">
      <Icon className="w-4 h-4 mb-2" style={{ color: accent }} />
      <div className="text-xl font-bold text-white font-mono">{value}</div>
      <div className="text-[10px] text-[#7280a0] mt-1">{label}</div>
    </div>
  )
}

function CountryRow({
  flag,
  country,
  city,
  load,
  bandwidth,
  selected,
  onClick,
}: {
  flag: string
  country: string
  city?: string
  load?: number
  bandwidth?: number
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-right ${
        selected ? "bg-violet-500/15 border border-violet-500/30" : "hover:bg-[#0d1422] border border-transparent"
      }`}
    >
      <span className="text-xl">{flag}</span>
      <div className="flex-1 min-w-0">
        <div className="text-sm text-white truncate">{country}</div>
        {city && <div className="text-[10px] text-[#7280a0] truncate">{city}</div>}
      </div>
      {bandwidth !== undefined && (
        <span className="text-[10px] font-mono text-cyan-400">{bandwidth}Mbps</span>
      )}
      {load !== undefined && (
        <div className="w-12 h-1.5 rounded-full bg-[#1f2937] overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.round(load * 100)}%`,
              background: load < 0.4 ? "#34d399" : load < 0.7 ? "#f59e0b" : "#fb7185",
            }}
          />
        </div>
      )}
    </button>
  )
}

function ToggleRow({
  icon: Icon,
  iconColor,
  title,
  subtitle,
  value,
  onToggle,
}: {
  icon: typeof Lock
  iconColor: string
  title: string
  subtitle: string
  value: boolean
  onToggle: (v: boolean) => void
}) {
  return (
    <button
      onClick={() => onToggle(!value)}
      className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-[#0d1422] border border-[#1f2937] hover:border-violet-500/30 transition-colors mb-2 text-right"
    >
      <Icon className="w-5 h-5 flex-shrink-0" style={{ color: iconColor }} />
      <div className="flex-1 min-w-0">
        <div className="text-sm text-white">{title}</div>
        <div className="text-[10px] text-[#7280a0] truncate">{subtitle}</div>
      </div>
      <div
        className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
          value ? "bg-violet-500" : "bg-[#1f2937]"
        }`}
      >
        <motion.div
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow"
          animate={{ left: value ? "calc(100% - 22px)" : "2px" }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
        />
      </div>
    </button>
  )
}
