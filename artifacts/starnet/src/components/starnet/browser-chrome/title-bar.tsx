/**
 * Desktop-only window title bar — three traffic-light dots on the left,
 * a centered title, and the user's flow-balance pill on the right.
 * Hidden on mobile (`md:flex`).
 */

import { Zap } from "lucide-react"

interface TitleBarProps {
  flowBalance: number
}

export function TitleBar({ flowBalance }: TitleBarProps) {
  return (
    <div className="hidden md:flex h-9 bg-[#0a0f18] items-center px-4 border-b border-[#1e293b]/50 select-none">
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 rounded-full bg-[#ff5f57] hover:brightness-110 cursor-pointer transition-all" />
        <div className="w-3 h-3 rounded-full bg-[#ffbd2e] hover:brightness-110 cursor-pointer transition-all" />
        <div className="w-3 h-3 rounded-full bg-[#28ca42] hover:brightness-110 cursor-pointer transition-all" />
      </div>
      <div className="flex-1 text-center">
        <span className="text-xs text-slate-500 font-medium tracking-wide">
          StarNet Portal
        </span>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0d1117] border border-[#1e293b]/50">
          <Zap className="w-3.5 h-3.5 text-teal-400" />
          <span className="text-xs font-mono text-teal-300">{flowBalance}</span>
        </div>
      </div>
    </div>
  )
}
