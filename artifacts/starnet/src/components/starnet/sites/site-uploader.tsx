"use client"

import { useCallback, useRef, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Upload, FileArchive, Loader2, Sparkles, AlertCircle, CheckCircle2 } from "lucide-react"
import { toast } from "sonner"
import { validateSiteName } from "@/lib/starnet/sites/types"
import type { SiteValueTag } from "@/lib/starnet/sites/types"
import type { RegisterSiteResult } from "@/lib/starnet/sites/types"

const VALUE_OPTIONS: { tag: SiteValueTag; label: string; color: string }[] = [
  { tag: "privacy", label: "خصوصية", color: "bg-violet-500/15 text-violet-300 border-violet-400/30" },
  { tag: "honesty", label: "صدق", color: "bg-teal-500/15 text-teal-300 border-teal-400/30" },
  { tag: "respect", label: "احترام", color: "bg-amber-500/15 text-amber-300 border-amber-400/30" },
  { tag: "security", label: "أمان", color: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30" },
  { tag: "transparency", label: "شفافية", color: "bg-sky-500/15 text-sky-300 border-sky-400/30" },
  { tag: "authenticity", label: "أصالة", color: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30" },
]

interface SiteUploaderProps {
  publishing: boolean
  onPublish: (input: {
    name: string
    description: string
    keywords: string[]
    valueTags: SiteValueTag[]
    zipFile: File
  }) => Promise<RegisterSiteResult>
  onCheckName: (name: string) => Promise<boolean>
}

export default function SiteUploader({ publishing, onPublish, onCheckName }: SiteUploaderProps) {
  const [name, setName] = useState("")
  const [nameStatus, setNameStatus] = useState<"idle" | "checking" | "available" | "taken" | "invalid">("idle")
  const [nameError, setNameError] = useState<string | null>(null)
  const [description, setDescription] = useState("")
  const [keywords, setKeywords] = useState("")
  const [valueTags, setValueTags] = useState<SiteValueTag[]>(["privacy", "honesty"])
  const [file, setFile] = useState<File | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const checkTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleNameChange = useCallback(
    (raw: string) => {
      const value = raw.toLowerCase().replace(/[^a-z0-9-]/g, "")
      setName(value)
      setNameError(null)
      if (checkTimer.current) clearTimeout(checkTimer.current)
      if (!value) {
        setNameStatus("idle")
        return
      }
      const v = validateSiteName(value)
      if (!v.ok) {
        setNameStatus("invalid")
        setNameError(v.error ?? null)
        return
      }
      setNameStatus("checking")
      checkTimer.current = setTimeout(async () => {
        const available = await onCheckName(value)
        setNameStatus(available ? "available" : "taken")
      }, 350)
    },
    [onCheckName],
  )

  const handleFile = useCallback((f: File | null) => {
    if (!f) return
    if (!f.name.toLowerCase().endsWith(".zip")) {
      toast.error("يجب أن يكون الملف بصيغة ZIP")
      return
    }
    setFile(f)
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragActive(false)
      handleFile(e.dataTransfer.files?.[0] ?? null)
    },
    [handleFile],
  )

  const toggleValue = useCallback((tag: SiteValueTag) => {
    setValueTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
  }, [])

  const canPublish = nameStatus === "available" && !!file && !publishing && valueTags.length > 0

  const submit = useCallback(async () => {
    if (!file || nameStatus !== "available") return
    const result = await onPublish({
      name,
      description: description.trim(),
      keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
      valueTags,
      zipFile: file,
    })
    if (result.ok) {
      toast.success("تم نشر الموقع بنجاح", { description: result.sgnUrl })
      setName("")
      setDescription("")
      setKeywords("")
      setFile(null)
      setNameStatus("idle")
    } else {
      toast.error(result.error ?? "فشل النشر", {
        description: result.violationDetails?.join(" • "),
      })
    }
  }, [file, nameStatus, name, description, keywords, valueTags, onPublish])

  return (
    <div className="rounded-2xl border border-violet-500/20 bg-gradient-to-br from-[#0d1117] via-[#0a0f18] to-[#0d1117] p-6 shadow-xl shadow-black/30">
      <div className="flex items-start gap-3 mb-6">
        <div className="p-2.5 rounded-xl bg-violet-500/15 border border-violet-400/30">
          <Sparkles className="w-5 h-5 text-violet-300" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white">انشر موقعك على StarNet</h3>
          <p className="text-xs text-slate-400 mt-1">رابط sgn:// لامركزي محمي بقيم الشبكة</p>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-2">اسم الموقع</label>
          <div className="relative">
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="my-awesome-site"
              dir="ltr"
              className="w-full px-3 py-2.5 pr-10 bg-[#0a0f18] border border-[#1e293b] rounded-lg text-sm text-slate-200 placeholder-slate-600 outline-none focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/20 transition-all font-mono"
            />
            <div className="absolute left-3 top-1/2 -translate-y-1/2">
              {nameStatus === "checking" && <Loader2 className="w-4 h-4 text-slate-500 animate-spin" />}
              {nameStatus === "available" && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              {(nameStatus === "taken" || nameStatus === "invalid") && (
                <AlertCircle className="w-4 h-4 text-rose-400" />
              )}
            </div>
          </div>
          <AnimatePresence>
            {(nameError || nameStatus === "taken") && (
              <motion.p
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="text-[11px] text-rose-400 mt-1.5"
              >
                {nameError ?? "هذا الاسم مستخدم بالفعل"}
              </motion.p>
            )}
            {nameStatus === "available" && (
              <motion.p
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="text-[11px] text-emerald-400 mt-1.5 font-mono"
              >
                ✓ متاح — سيكون عنوانك: sgn://your-id.{name}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">الوصف</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="موقع شخصي عن السفر والتقنية"
              maxLength={280}
              className="w-full px-3 py-2.5 bg-[#0a0f18] border border-[#1e293b] rounded-lg text-sm text-slate-200 placeholder-slate-600 outline-none focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/20 transition-all"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">كلمات مفتاحية (مفصولة بفواصل)</label>
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="travel, tech, blog"
              className="w-full px-3 py-2.5 bg-[#0a0f18] border border-[#1e293b] rounded-lg text-sm text-slate-200 placeholder-slate-600 outline-none focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/20 transition-all"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-2">قيم الموقع (يلتزم بها للحصول على المكافآت)</label>
          <div className="flex flex-wrap gap-2">
            {VALUE_OPTIONS.map((opt) => {
              const active = valueTags.includes(opt.tag)
              return (
                <button
                  key={opt.tag}
                  type="button"
                  onClick={() => toggleValue(opt.tag)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                    active ? opt.color : "bg-[#0a0f18] border-[#1e293b] text-slate-500 hover:border-slate-700"
                  }`}
                >
                  {active && "✓ "}{opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-2">ملف الموقع (ZIP يحتوي على index.html)</label>
          <div
            onDragEnter={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`relative cursor-pointer rounded-xl border-2 border-dashed transition-all ${
              dragActive
                ? "border-violet-400 bg-violet-500/5"
                : file
                  ? "border-emerald-500/40 bg-emerald-500/5"
                  : "border-[#1e293b] hover:border-violet-500/40 bg-[#0a0f18]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
            <div className="flex items-center justify-center gap-3 py-8 px-4">
              {file ? (
                <>
                  <FileArchive className="w-6 h-6 text-emerald-400" />
                  <div>
                    <p className="text-sm font-semibold text-slate-200">{file.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono">{(file.size / 1024).toFixed(1)} KB</p>
                  </div>
                </>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-500" />
                  <div>
                    <p className="text-sm font-semibold text-slate-300">اسحب ملف ZIP هنا أو انقر للاختيار</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">حد أقصى 10 ميجابايت — يجب أن يحتوي على index.html</p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <motion.button
          whileHover={canPublish ? { scale: 1.01 } : undefined}
          whileTap={canPublish ? { scale: 0.99 } : undefined}
          onClick={submit}
          disabled={!canPublish}
          className={`w-full py-3 rounded-xl font-bold text-sm transition-all ${
            canPublish
              ? "bg-gradient-to-r from-violet-600 via-fuchsia-600 to-violet-600 text-white shadow-lg shadow-violet-500/30 hover:shadow-violet-500/50"
              : "bg-[#0a0f18] text-slate-600 cursor-not-allowed border border-[#1e293b]"
          }`}
        >
          {publishing ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              جارٍ النشر…
            </span>
          ) : (
            "نشر الموقع على SGN"
          )}
        </motion.button>
      </div>
    </div>
  )
}
