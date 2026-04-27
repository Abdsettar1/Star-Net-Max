/**
 * Structured ring-buffer logger used across StarNet.
 *
 * - Keeps the last `MAX_LOGS` entries in memory (browser dev tools fallback).
 * - Mirrors entries to `console.*` only when `enableConsole` is true.
 *   Console output is auto-disabled when `NODE_ENV === "production"` so
 *   builds don't leak diagnostic spam to end users.
 * - `setConsoleEnabled(false)` lets test suites silence stdout.
 */

export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "CRITICAL"

export interface LogEntry {
  timestamp: number
  level: LogLevel
  module: string
  message: string
  data?: unknown
  error?: unknown
}

const MAX_LOGS = 1000

export class Logger {
  private logs: LogEntry[] = []
  private maxLogs = MAX_LOGS
  private enableConsole =
    typeof process !== "undefined" && process.env?.NODE_ENV === "production"
      ? false
      : true

  setConsoleEnabled(enabled: boolean) {
    this.enableConsole = enabled
  }

  log(
    level: LogLevel,
    module: string,
    message: string,
    data?: unknown,
    error?: unknown,
  ) {
    const entry: LogEntry = {
      timestamp: Date.now(),
      level,
      module,
      message,
      data,
      error,
    }

    this.logs.push(entry)
    if (this.logs.length > this.maxLogs) {
      this.logs.shift()
    }

    if (this.enableConsole) {
      const prefix = `[${module}] ${message}`
      switch (level) {
        case "DEBUG":
          console.debug(prefix, data)
          break
        case "INFO":
          console.info(prefix, data)
          break
        case "WARN":
          console.warn(prefix, data)
          break
        case "ERROR":
          console.error(prefix, error || data)
          break
        case "CRITICAL":
          console.error(`🔴 CRITICAL: ${prefix}`, error || data)
          break
      }
    }
  }

  getLogs(level?: LogLevel): LogEntry[] {
    return level ? this.logs.filter((l) => l.level === level) : this.logs
  }

  clearLogs() {
    this.logs = []
  }
}

/** Process-wide singleton. */
export const logger = new Logger()
