/**
 * Legacy ValueEngine — content moderation under the StarNet Value
 * Protocol (SVP). Detects four classes of policy violations through
 * bilingual lexical patterns:
 *
 *   - hate speech    (-40 score, critical)
 *   - explicit       (-35 score, critical)
 *   - spam           (-20 score, moderate)
 *   - phishing       (-45 score, critical)
 *
 * Plus a soft warning for excessive content length.
 *
 * `isValid` is true iff there are zero `critical` violations. `score`
 * starts at 100 and decreases per category — but each category only
 * deducts once (first match wins) so the worst case is bounded.
 *
 * NOTE: the modern stack uses `values/value-engine.ts` instead. This
 * file is kept because `apps/registry.ts` (and the legacy search panel)
 * still depend on it.
 */

import type {
  ContentAnalysisResult,
  ContentViolation,
  SearchResult,
} from "./types"

const INITIAL_SCORE = 100
const MAX_CONTENT_LENGTH = 10_000
const QUICK_SCORE_DEDUCTION = 25

export class ValueEngine {
  private hateSpeechPatterns: string[] = [
    "كراهية",
    "عنصرية",
    "تمييز",
    "إرهاب",
    "تطرف",
    "hate",
    "racism",
    "discrimination",
    "terrorism",
    "extremism",
  ]

  private explicitPatterns: string[] = [
    "إباحية",
    "جنسي",
    "عنف",
    "قتل",
    "تعذيب",
    "porn",
    "explicit",
    "violence",
    "gore",
    "torture",
  ]

  private spamPatterns: string[] = [
    "اشترك الآن",
    "فرصة ذهبية",
    "ربح مضمون",
    "مجاني 100%",
    "click here",
    "free money",
    "guaranteed profit",
    "act now",
  ]

  private phishingPatterns: string[] = [
    "تحقق من حسابك",
    "كلمة المرور",
    "بيانات البنك",
    "verify account",
    "password reset",
    "bank details",
    "urgent action",
  ]

  async analyzeContent(content: string): Promise<ContentAnalysisResult> {
    const violations: ContentViolation[] = []
    let score = INITIAL_SCORE
    const recommendations: string[] = []
    const lowerContent = content.toLowerCase()

    for (const pattern of this.hateSpeechPatterns) {
      if (lowerContent.includes(pattern)) {
        violations.push({
          type: "hate-speech",
          severity: "critical",
          message: "محتوى يحتوي على خطاب كراهية",
          details: `تم اكتشاف: ${pattern}`,
        })
        score -= 40
        break
      }
    }

    for (const pattern of this.explicitPatterns) {
      if (lowerContent.includes(pattern)) {
        violations.push({
          type: "explicit-content",
          severity: "critical",
          message: "محتوى غير لائق",
          details: "تم اكتشاف محتوى صريح",
        })
        score -= 35
        break
      }
    }

    for (const pattern of this.spamPatterns) {
      if (lowerContent.includes(pattern)) {
        violations.push({
          type: "spam",
          severity: "moderate",
          message: "يبدو أن المحتوى سبام",
          details: "أنماط سبام مكتشفة",
        })
        score -= 20
        break
      }
    }

    for (const pattern of this.phishingPatterns) {
      if (lowerContent.includes(pattern)) {
        violations.push({
          type: "phishing",
          severity: "critical",
          message: "احتمال محاولة احتيال",
          details: "تحذير: قد يكون هذا المحتوى محاولة تصيد",
        })
        score -= 45
        break
      }
    }

    if (content.length > MAX_CONTENT_LENGTH) {
      violations.push({
        type: "excessive-length",
        severity: "warning",
        message: "محتوى طويل جداً",
      })
      score -= 5
    }

    if (violations.some((v) => v.type === "spam")) {
      recommendations.push("تجنب استخدام عبارات ترويجية مبالغ فيها")
    }
    if (violations.some((v) => v.severity === "critical")) {
      recommendations.push("يرجى مراجعة سياسة المحتوى في StarNet")
    }

    return {
      isValid: violations.filter((v) => v.severity === "critical").length === 0,
      violations,
      score: Math.max(0, score),
      recommendations,
      processedAt: Date.now(),
    }
  }

  async filterResults(results: SearchResult[]): Promise<SearchResult[]> {
    const filtered: SearchResult[] = []

    for (const result of results) {
      const analysis = await this.analyzeContent(
        `${result.title} ${result.description}`,
      )

      if (analysis.isValid) {
        if (analysis.violations.length > 0) {
          result.warnings = analysis.violations.map((v) => v.message)
        }
        filtered.push(result)
      }
    }

    return filtered
  }

  /**
   * Cheap heuristic score (0..100) without the full violation report.
   * Each hate or explicit pattern hit deducts `QUICK_SCORE_DEDUCTION`.
   */
  getContentScore(content: string): number {
    let score = INITIAL_SCORE
    const lower = content.toLowerCase()

    for (const pattern of [...this.hateSpeechPatterns, ...this.explicitPatterns]) {
      if (lower.includes(pattern)) score -= QUICK_SCORE_DEDUCTION
    }

    return Math.max(0, score)
  }
}

/** Process-wide singleton (legacy). */
export const valueEngine = new ValueEngine()
