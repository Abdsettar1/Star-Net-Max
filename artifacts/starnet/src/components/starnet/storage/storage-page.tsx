"use client"

/**
 * Encrypted Storage Page — file vault on top of `encryptedStorage`.
 *
 * The user can upload any file; it's encrypted in-browser with AES-GCM
 * (key derived from the active identity), then persisted through the
 * distributed storage layer. Files can be downloaded back as Blobs and
 * deleted permanently. Each upload costs Flow.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { motion } from "framer-motion"
import {
  Database,
  Download,
  File as FileIcon,
  FileImage,
  FileText,
  Lock,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react"
import { toast } from "sonner"
import { flowEconomy, type LiquidIdentityData } from "@/lib/starnet/core"
import {
  encryptedStorage,
  type EncryptedFileMeta,
} from "@/lib/starnet/storage/encrypted-storage"

interface StoragePageProps {
  identity: LiquidIdentityData
}

const COST_PER_UPLOAD = 5
const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB ceiling for the demo

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString("ar-EG", {
    dateStyle: "short",
    timeStyle: "short",
  })
}

function iconFor(mime: string) {
  if (mime.startsWith("image/")) return FileImage
  if (mime.startsWith("text/") || mime.includes("json") || mime.includes("xml"))
    return FileText
  return FileIcon
}

export default function StoragePage({ identity }: StoragePageProps) {
  const [files, setFiles] = useState<EncryptedFileMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const refresh = async () => {
    const list = await encryptedStorage.listFiles()
    setFiles(list)
  }

  useEffect(() => {
    encryptedStorage.setSecret(`vault:${identity.id}`)
    void refresh().finally(() => setLoading(false))
  }, [identity.id])

  const totalSize = useMemo(
    () => files.reduce((sum, f) => sum + f.size, 0),
    [files],
  )

  const handlePickFile = () => inputRef.current?.click()

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = "" // allow re-uploading the same file later
    if (!file) return
    if (file.size > MAX_FILE_SIZE) {
      toast.error("الملف كبير جداً", {
        description: `الحد الأقصى ${formatSize(MAX_FILE_SIZE)}`,
      })
      return
    }
    if (flowEconomy.getBalance(identity.id) < COST_PER_UPLOAD) {
      toast.error("رصيد غير كافٍ", {
        description: `كل عملية رفع تكلف ${COST_PER_UPLOAD} تدفق`,
      })
      return
    }
    setUploading(true)
    try {
      await flowEconomy.consume(identity.id, "storage_increase")
      const meta = await encryptedStorage.storeFile(file)
      toast.success("تم تشفير ورفع الملف", {
        description: meta.name,
      })
      await refresh()
    } catch (err) {
      toast.error("فشل رفع الملف", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setUploading(false)
    }
  }

  const handleDownload = async (meta: EncryptedFileMeta) => {
    setDownloadingId(meta.id)
    try {
      const decrypted = await encryptedStorage.loadFile(meta.id)
      if (!decrypted) {
        toast.error("تعذّر فك التشفير")
        return
      }
      const url = URL.createObjectURL(decrypted.blob)
      const a = document.createElement("a")
      a.href = url
      a.download = meta.name
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDelete = async (meta: EncryptedFileMeta) => {
    if (!window.confirm(`حذف الملف "${meta.name}" نهائياً؟`)) return
    await encryptedStorage.deleteFile(meta.id)
    toast.success("تم حذف الملف")
    await refresh()
  }

  return (
    <div className="min-h-full p-4 md:p-6 bg-[#080c14]">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="rounded-2xl bg-gradient-to-br from-emerald-500/10 via-[#0d1117] to-[#0d1117] border border-emerald-500/20 p-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
                <Database className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">التخزين المشفر</h1>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  AES-256-GCM · المفتاح مشتق من هويتك
                </p>
              </div>
            </div>
            <div className="text-left">
              <div className="text-xs text-slate-500">المساحة المستخدمة</div>
              <div className="text-lg font-mono text-white">
                {formatSize(totalSize)}
              </div>
              <div className="text-xs text-slate-500">{files.length} ملف</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 flex-wrap">
            <button
              onClick={handlePickFile}
              disabled={uploading}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-slate-900 font-medium text-sm hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              رفع ملف ({COST_PER_UPLOAD} تدفق)
            </button>
            <input
              type="file"
              ref={inputRef}
              onChange={handleUpload}
              className="hidden"
            />
            <span className="text-xs text-slate-500">
              الحد الأقصى: {formatSize(MAX_FILE_SIZE)} · يُشفَّر الملف قبل
              مغادرة المتصفح
            </span>
          </div>
        </div>

        {/* List */}
        <div className="rounded-2xl bg-[#0d1117] border border-[#1e293b] overflow-hidden">
          {loading ? (
            <div className="p-8 text-center">
              <Loader2 className="w-6 h-6 mx-auto animate-spin text-emerald-400" />
            </div>
          ) : files.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-sm">
              لا توجد ملفات بعد. ابدأ برفع أول ملف مشفر.
            </div>
          ) : (
            <ul className="divide-y divide-[#1e293b]">
              {files.map((meta) => {
                const Icon = iconFor(meta.mimeType)
                return (
                  <motion.li
                    key={meta.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex items-center gap-3 p-4 hover:bg-[#0a0e16]/40 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                      <Icon className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white truncate">
                        {meta.name}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>{formatSize(meta.size)}</span>
                        <span>·</span>
                        <span>{formatDate(meta.createdAt)}</span>
                        <span>·</span>
                        <span className="font-mono text-[10px]">
                          {meta.mimeType}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleDownload(meta)}
                        disabled={downloadingId === meta.id}
                        className="p-2 rounded-lg hover:bg-[#16162a] text-slate-400 hover:text-emerald-400 transition-colors"
                        title="تنزيل وفك التشفير"
                      >
                        {downloadingId === meta.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={() => handleDelete(meta)}
                        className="p-2 rounded-lg hover:bg-[#16162a] text-slate-400 hover:text-rose-400 transition-colors"
                        title="حذف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
