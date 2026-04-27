/**
 * Floating security-info popup, anchored under the URL bar.
 * Renders only when `show` is true; AnimatePresence handles the
 * fade-in/out from the parent.
 */

import { motion } from "framer-motion"
import { CheckCircle, Shield } from "lucide-react"

export function SecurityPopup() {
  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="absolute top-24 md:top-32 left-4 right-4 md:left-1/2 md:-translate-x-1/2 md:right-auto z-50 md:w-80 p-4 rounded-xl bg-[#0d1117] border border-[#1e293b] shadow-2xl shadow-black/50"
    >
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-teal-500/10">
          <Shield className="w-5 h-5 text-teal-400" />
        </div>
        <div className="flex-1">
          <h4 className="font-semibold text-white mb-1">الاتصال آمن</h4>
          <p className="text-xs text-slate-400 mb-3 leading-relaxed">
            هذا الاتصال يستخدم بروتوكول StarNet للتشفير من طرف لطرف.
          </p>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <CheckCircle className="w-3.5 h-3.5 text-teal-400" />
              <span>تشفير من طرف لطرف</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <CheckCircle className="w-3.5 h-3.5 text-teal-400" />
              <span>لا تتبع أو مراقبة</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <CheckCircle className="w-3.5 h-3.5 text-teal-400" />
              <span>شبكة لا مركزية</span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
