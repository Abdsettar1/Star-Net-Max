/**
 * Arabic-locale timestamp formatting used in the chat list.
 * Pure function — easy to unit-test without spinning up the full engine.
 */

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS

const ARABIC_WEEKDAYS = [
  "الأحد",
  "الإثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
] as const

/**
 * Format a timestamp for the Arabic chat UI:
 *   - < 1 minute      → "الآن"
 *   - < 1 hour        → "N د" (N minutes)
 *   - < 1 day         → "HH:MM" (Arabic locale)
 *   - < 1 week        → Arabic weekday name
 *   - otherwise       → "DD MMM" (Arabic locale)
 *
 * `now` is injectable so tests can pin behaviour without mocking time.
 */
export function formatMessageTimestamp(timestamp: number, now: number = Date.now()): string {
  const diff = now - timestamp
  const date = new Date(timestamp)

  if (diff < MINUTE_MS) return "الآن"
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} د`
  if (diff < DAY_MS) {
    return date.toLocaleTimeString("ar-SA", {
      hour: "2-digit",
      minute: "2-digit",
    })
  }
  if (diff < WEEK_MS) {
    return ARABIC_WEEKDAYS[date.getDay()]
  }
  return date.toLocaleDateString("ar-SA", { month: "short", day: "numeric" })
}
