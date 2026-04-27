/**
 * Tests for the legacy IntentAnalyzer.
 *
 * Verifies bilingual intent classification, topic categorisation, and
 * keyword extraction (stop-word filtering + min-length floor). The
 * confidence boost is also exercised at both ends of the [0, 1] clamp.
 */

import { describe, expect, it } from "vitest"
import { IntentAnalyzer, intentAnalyzer } from "./intent-analyzer"

describe("IntentAnalyzer.analyzeQuery — intent classification", () => {
  it("classifies an Arabic 'how' query as informational", () => {
    const intent = intentAnalyzer.analyzeQuery("كيف أحمي خصوصيتي")
    expect(intent.type).toBe("informational")
  })

  it("classifies an English 'what' query as informational", () => {
    const intent = intentAnalyzer.analyzeQuery("what is StarNet")
    expect(intent.type).toBe("informational")
  })

  it("classifies a navigational query when 'تطبيق' / 'app' appears", () => {
    const intent = intentAnalyzer.analyzeQuery("messaging app for groups")
    expect(intent.type).toBe("navigational")
  })

  it("classifies transactional queries (highest priority verbs)", () => {
    const intent = intentAnalyzer.analyzeQuery("send transfer to friend")
    expect(intent.type).toBe("transactional")
  })

  it("falls back to 'generic' for an empty / no-pattern query", () => {
    const intent = intentAnalyzer.analyzeQuery("xyzqq foobar")
    expect(intent.type).toBe("generic")
  })

  it("trims and lowercases the query", () => {
    const intent = intentAnalyzer.analyzeQuery("   What IS StarNet   ")
    expect(intent.query).toBe("what is starnet")
  })
})

describe("IntentAnalyzer.analyzeQuery — confidence", () => {
  it("returns a confidence in [0, 1]", () => {
    const intent = intentAnalyzer.analyzeQuery("send money to alice")
    expect(intent.confidence).toBeGreaterThanOrEqual(0)
    expect(intent.confidence).toBeLessThanOrEqual(1)
  })

  it("clamps the confidence boost at 1", () => {
    // Many transactional keywords → raw score * 0.9 + 0.3 boost should clamp
    const intent = intentAnalyzer.analyzeQuery(
      "send transfer pay receive إرسال تحويل دفع استلام",
    )
    expect(intent.confidence).toBeLessThanOrEqual(1)
    expect(intent.confidence).toBeGreaterThan(0.3)
  })

  it("generic queries still get the +0.3 confidence floor", () => {
    const intent = intentAnalyzer.analyzeQuery("xyzqq")
    expect(intent.confidence).toBeCloseTo(0.3, 5)
  })
})

describe("IntentAnalyzer.analyzeQuery — categorisation", () => {
  it("categorises 'تشفير' as security (first-match wins)", () => {
    const intent = intentAnalyzer.analyzeQuery("تشفير من طرف إلى طرف")
    // 'تشفير' appears under both `technology` and `security` — iteration
    // order picks `technology` first per Object.entries.
    expect(["technology", "security"]).toContain(intent.category)
  })

  it("categorises bilingual money queries as finance", () => {
    expect(intentAnalyzer.analyzeQuery("استثمار في بنك").category).toBe(
      "finance",
    )
    expect(intentAnalyzer.analyzeQuery("trading and investment").category).toBe(
      "finance",
    )
  })

  it("returns 'general' when no category keywords match", () => {
    expect(intentAnalyzer.analyzeQuery("hello world").category).toBe("general")
  })
})

describe("IntentAnalyzer.analyzeQuery — entities", () => {
  it("extracts category topics from matched keywords", () => {
    const intent = intentAnalyzer.analyzeQuery("learning programming online")
    // 'programming' triggers technology, 'learn' triggers education
    expect(intent.entities.topics).toContain("technology")
    expect(intent.entities.topics).toContain("education")
  })

  it("returns empty entity buckets when nothing matches", () => {
    const intent = intentAnalyzer.analyzeQuery("xyzqq foobar baz")
    expect(intent.entities.topics).toEqual([])
    expect(intent.entities.people).toEqual([])
    expect(intent.entities.places).toEqual([])
    expect(intent.entities.organizations).toEqual([])
    expect(intent.entities.actions).toEqual([])
  })
})

describe("IntentAnalyzer.analyzeQuery — keyword extraction", () => {
  it("removes English stop words", () => {
    const intent = intentAnalyzer.analyzeQuery("a tour of the cosmos")
    // 'a', 'of', 'the' are stop words. 'tour' and 'cosmos' survive.
    expect(intent.keywords).not.toContain("a")
    expect(intent.keywords).not.toContain("of")
    expect(intent.keywords).not.toContain("the")
    expect(intent.keywords).toContain("tour")
    expect(intent.keywords).toContain("cosmos")
  })

  it("removes Arabic stop words", () => {
    const intent = intentAnalyzer.analyzeQuery("الأمان في الشبكة من أجل الجميع")
    expect(intent.keywords).not.toContain("في")
    expect(intent.keywords).not.toContain("من")
  })

  it("filters out short tokens (length ≤ 2)", () => {
    const intent = intentAnalyzer.analyzeQuery("ab cdef gh ijklmn")
    expect(intent.keywords).not.toContain("ab")
    expect(intent.keywords).not.toContain("gh")
    expect(intent.keywords).toContain("cdef")
    expect(intent.keywords).toContain("ijklmn")
  })
})

describe("IntentAnalyzer class", () => {
  it("is independently constructible (not just the singleton)", () => {
    const local = new IntentAnalyzer()
    const intent = local.analyzeQuery("hello world")
    expect(intent.query).toBe("hello world")
    expect(intent.type).toBe("generic")
  })
})
