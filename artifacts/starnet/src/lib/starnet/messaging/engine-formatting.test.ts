/**
 * Unit tests for the Arabic-locale timestamp formatter.
 *
 * Uses an injectable `now` (no fake timers) so cases stay deterministic
 * across runs and CI environments.
 */

import { describe, expect, it } from "vitest"
import { formatMessageTimestamp } from "./engine-formatting"

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY

// A fixed reference instant so weekday / locale assertions are stable.
//   2025-06-04T14:00:00.000Z is a Wednesday in UTC.
const NOW = Date.parse("2025-06-04T14:00:00.000Z")

describe("formatMessageTimestamp", () => {
  it('< 1 minute → "الآن"', () => {
    expect(formatMessageTimestamp(NOW - 0, NOW)).toBe("الآن")
    expect(formatMessageTimestamp(NOW - 30 * SECOND, NOW)).toBe("الآن")
    expect(formatMessageTimestamp(NOW - (MINUTE - 1), NOW)).toBe("الآن")
  })

  it('1 minute exactly → "1 د"', () => {
    expect(formatMessageTimestamp(NOW - MINUTE, NOW)).toBe("1 د")
  })

  it("< 1 hour → minutes count", () => {
    expect(formatMessageTimestamp(NOW - 5 * MINUTE, NOW)).toBe("5 د")
    expect(formatMessageTimestamp(NOW - 59 * MINUTE, NOW)).toBe("59 د")
  })

  it("< 1 day → time of day in Arabic locale (HH:MM)", () => {
    const out = formatMessageTimestamp(NOW - 2 * HOUR, NOW)
    // Arabic locale (`ar-SA`) uses Arabic-Indic digits (٠-٩) by default
    // in this Node/ICU build, so accept either digit family. Just assert
    // we got a 1-2 digit + separator + 2 digit shape.
    expect(out).toMatch(/[\d٠-٩]{1,2}.+[\d٠-٩]{2}/u)
    // And that it's not one of the bucket fallbacks.
    expect(out).not.toBe("الآن")
    expect(out).not.toMatch(/^[\d٠-٩]+ د$/u)
  })

  it("< 1 week → Arabic weekday name", () => {
    // 3 days before the Wednesday reference → Sunday → "الأحد".
    expect(formatMessageTimestamp(NOW - 3 * DAY, NOW)).toBe("الأحد")
    // 1 day before → Tuesday → "الثلاثاء".
    expect(formatMessageTimestamp(NOW - 1 * DAY, NOW)).toBe("الثلاثاء")
    // 6 days before → Thursday → "الخميس".
    expect(formatMessageTimestamp(NOW - 6 * DAY, NOW)).toBe("الخميس")
  })

  it("≥ 1 week → date string in Arabic locale", () => {
    const out = formatMessageTimestamp(NOW - 8 * DAY, NOW)
    expect(out).toBeTypeOf("string")
    expect(out.length).toBeGreaterThan(0)
    // Not one of the shorter buckets.
    expect(out).not.toBe("الآن")
    expect(out).not.toMatch(/^[\d٠-٩]+ د$/u)
    // Not just a weekday.
    expect([
      "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت",
    ]).not.toContain(out)
  })

  it("uses Date.now() when no `now` is supplied", () => {
    // Just round-trip a value 10s in the past — should hit the "الآن"
    // bucket regardless of the wall clock.
    const past = Date.now() - 10 * SECOND
    expect(formatMessageTimestamp(past)).toBe("الآن")
  })

  it("treats the boundary at exactly 1 week as the date branch", () => {
    // Exactly 1 week → falls outside the < WEEK guard → date branch.
    const out = formatMessageTimestamp(NOW - WEEK, NOW)
    expect([
      "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت",
    ]).not.toContain(out)
  })
})
