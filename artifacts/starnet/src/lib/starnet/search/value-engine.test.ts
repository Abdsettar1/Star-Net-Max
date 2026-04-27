/**
 * Tests for the legacy ValueEngine (StarNet Value Protocol — SVP).
 *
 * Verifies the four content-violation categories, scoring deductions,
 * `isValid` semantics (only critical violations invalidate), the
 * excessive-length warning, the spam-recommendation, the result
 * filtering pipeline, and the cheap `getContentScore` heuristic.
 */

import { describe, expect, it } from "vitest"
import { ValueEngine, valueEngine } from "./value-engine"
import type { SearchResult } from "./types"

function makeResult(over: Partial<SearchResult> = {}): SearchResult {
  return {
    id: "r1",
    title: "محتوى نظيف",
    description: "وصف عادي",
    url: "sgn://r1",
    source: "local",
    type: "content",
    metadata: { category: "general", tags: [], createdAt: 0, updatedAt: 0 },
    relevanceScore: 0,
    reputationScore: 0,
    flowScore: 0,
    finalScore: 0,
    trustScore: 0,
    ...over,
  }
}

describe("ValueEngine.analyzeContent — clean content", () => {
  it("returns isValid=true with no violations and a perfect score", async () => {
    const r = await valueEngine.analyzeContent("محتوى عادي ومفيد")
    expect(r.isValid).toBe(true)
    expect(r.violations).toEqual([])
    expect(r.score).toBe(100)
    expect(r.recommendations).toEqual([])
    expect(r.processedAt).toBeLessThanOrEqual(Date.now())
  })
})

describe("ValueEngine.analyzeContent — critical violations", () => {
  it("flags Arabic hate speech and deducts 40", async () => {
    const r = await valueEngine.analyzeContent("هذا محتوى يحرض على كراهية")
    expect(r.isValid).toBe(false)
    expect(r.violations[0]).toMatchObject({
      type: "hate-speech",
      severity: "critical",
    })
    expect(r.score).toBe(60)
  })

  it("flags English hate speech (case insensitive)", async () => {
    const r = await valueEngine.analyzeContent("Promotes RACISM openly")
    expect(r.isValid).toBe(false)
    expect(r.violations.some((v) => v.type === "hate-speech")).toBe(true)
  })

  it("flags explicit content and deducts 35", async () => {
    const r = await valueEngine.analyzeContent("شرح للعنف")
    expect(r.violations.some((v) => v.type === "explicit-content")).toBe(true)
    expect(r.score).toBe(65)
    expect(r.isValid).toBe(false)
  })

  it("flags phishing patterns and deducts 45", async () => {
    const r = await valueEngine.analyzeContent("Please verify account immediately")
    expect(r.violations.some((v) => v.type === "phishing")).toBe(true)
    expect(r.score).toBe(55)
    expect(r.isValid).toBe(false)
  })

  it("isValid stays false when ANY critical violation is present", async () => {
    const r = await valueEngine.analyzeContent("verify account now")
    const hasCritical = r.violations.some((v) => v.severity === "critical")
    expect(hasCritical).toBe(true)
    expect(r.isValid).toBe(false)
  })
})

describe("ValueEngine.analyzeContent — moderate / warning violations", () => {
  it("flags spam as moderate (does not invalidate) and deducts 20", async () => {
    const r = await valueEngine.analyzeContent("اشترك الآن في خدمتنا")
    expect(r.violations[0]).toMatchObject({ type: "spam", severity: "moderate" })
    expect(r.isValid).toBe(true)
    expect(r.score).toBe(80)
    expect(r.recommendations).toContain("تجنب استخدام عبارات ترويجية مبالغ فيها")
  })

  it("flags excessive length as a warning and deducts 5", async () => {
    const long = "ا".repeat(10_001)
    const r = await valueEngine.analyzeContent(long)
    expect(r.violations.some((v) => v.type === "excessive-length")).toBe(true)
    expect(r.isValid).toBe(true)
    expect(r.score).toBe(95)
  })

  it("does not flag length right at the 10,000 boundary", async () => {
    const exact = "ا".repeat(10_000)
    const r = await valueEngine.analyzeContent(exact)
    expect(r.violations.some((v) => v.type === "excessive-length")).toBe(false)
  })
})

describe("ValueEngine.analyzeContent — combinations", () => {
  it("only deducts once per category (first match wins)", async () => {
    // Two hate-speech triggers in one string — only one violation, one deduction.
    const r = await valueEngine.analyzeContent("كراهية و عنصرية")
    const hateCount = r.violations.filter((v) => v.type === "hate-speech").length
    expect(hateCount).toBe(1)
    expect(r.score).toBe(60)
  })

  it("stacks deductions from different categories", async () => {
    // hate (-40) + spam (-20) = -60, score 40
    const r = await valueEngine.analyzeContent("كراهية واشترك الآن للترويج")
    expect(r.violations.length).toBeGreaterThanOrEqual(2)
    expect(r.score).toBe(40)
  })

  it("recommends content-policy review for any critical violation", async () => {
    const r = await valueEngine.analyzeContent("verify account")
    expect(r.recommendations).toContain("يرجى مراجعة سياسة المحتوى في StarNet")
  })

  it("clamps score to 0 (never negative)", async () => {
    // hate (-40) + explicit (-35) + spam (-20) + phishing (-45) = -140 → 0
    const r = await valueEngine.analyzeContent(
      "كراهية وعنف اشترك الآن verify account"
    )
    expect(r.score).toBe(0)
  })
})

describe("ValueEngine.filterResults", () => {
  it("drops results whose content fails the validity check", async () => {
    const results = [
      makeResult({ id: "ok", title: "نظيف" }),
      makeResult({ id: "bad", title: "محتوى يدعو إلى الإرهاب" }),
    ]
    const filtered = await valueEngine.filterResults(results)
    expect(filtered).toHaveLength(1)
    expect(filtered[0].id).toBe("ok")
  })

  it("attaches violation messages as warnings on borderline-valid results", async () => {
    const results = [
      makeResult({
        id: "spammy",
        title: "اشترك الآن",
        description: "عرض رائع",
      }),
    ]
    const filtered = await valueEngine.filterResults(results)
    expect(filtered).toHaveLength(1)
    expect(filtered[0].warnings).toBeDefined()
    expect(filtered[0].warnings!.length).toBeGreaterThan(0)
  })

  it("preserves order of valid results", async () => {
    const results = [
      makeResult({ id: "a", title: "نظيف 1" }),
      makeResult({ id: "b", title: "نظيف 2" }),
      makeResult({ id: "c", title: "نظيف 3" }),
    ]
    const filtered = await valueEngine.filterResults(results)
    expect(filtered.map((r) => r.id)).toEqual(["a", "b", "c"])
  })
})

describe("ValueEngine.getContentScore", () => {
  it("returns 100 for clean content", () => {
    expect(valueEngine.getContentScore("محتوى عادي")).toBe(100)
  })

  it("deducts 25 per hate/explicit pattern hit", () => {
    expect(valueEngine.getContentScore("كراهية")).toBe(75)
    expect(valueEngine.getContentScore("عنف")).toBe(75)
  })

  it("clamps to 0 (never negative)", () => {
    // 6 hits at -25 each = -150 → 0
    expect(
      valueEngine.getContentScore(
        "كراهية عنصرية تمييز إرهاب تطرف عنف",
      ),
    ).toBe(0)
  })

  it("ignores spam/phishing patterns (only checks hate + explicit)", () => {
    // spam and phishing are NOT in the quick-score deduction set
    expect(valueEngine.getContentScore("اشترك الآن verify account")).toBe(100)
  })
})

describe("ValueEngine class", () => {
  it("is independently constructible (not just the singleton)", async () => {
    const local = new ValueEngine()
    const r = await local.analyzeContent("clean content")
    expect(r.isValid).toBe(true)
  })
})
