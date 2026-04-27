/**
 * Bottom status bar — pulse dot + "متصل بشبكة StarNet" on the left,
 * shield + "محمي" on the right. Stays at the bottom of the viewport.
 */

import { Shield } from "lucide-react"

export function StatusBar() {
  return (
    <div className="h-6 md:h-7 bg-[#0a0f18] flex items-center justify-between px-3 md:px-4 border-t border-[#1e293b]/50 text-[10px] font-mono">
      <div className="flex items-center gap-2 md:gap-4">
        <div className="flex items-center gap-1.5">
          <div className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse" />
          <span className="text-slate-500 hidden sm:inline">
            متصل بشبكة StarNet
          </span>
          <span className="text-slate-500 sm:hidden">متصل</span>
        </div>
      </div>
      <div className="flex items-center gap-2 md:gap-4">
        <div className="flex items-center gap-1.5">
          <Shield className="w-3 h-3 text-teal-400" />
          <span className="text-teal-400">محمي</span>
        </div>
      </div>
    </div>
  )
}
