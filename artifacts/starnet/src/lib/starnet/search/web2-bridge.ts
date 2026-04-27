/**
 * Legacy Web2Bridge — analyses external Web2 URLs for known trackers,
 * malware domains, and phishing patterns before allowing a "safe visit"
 * through the gateway. Proposes StarNet-native alternatives via
 * `findAlternatives(url)`.
 *
 * Threat-level scoring:
 *   - +1 per known tracker
 *   - +5 if the domain is on the malware blocklist
 *   - +4 if the URL matches a phishing regex
 *   - safe to visit  ⇔  threatLevel < 5  ∧  !malware  ∧  !phishing
 *
 * NOTE: the modern bridge lives at `bridge/web2-bridge.ts`. This file
 * is preserved for the legacy search stack used by the search panel.
 */

import type { SearchResult, SiteAnalysis, Web2VisitResult } from "./types"

const SAFE_THRESHOLD = 5

export class Web2Bridge {
  private knownTrackers: string[] = [
    "google-analytics",
    "facebook.com/tr",
    "doubleclick.net",
    "analytics",
    "tracking",
    "pixel",
    "beacon",
  ]

  private knownMalware: string[] = ["malware-domain.com", "phishing-site.net"]

  private adPatterns: string[] = [
    "googlesyndication",
    "adservice",
    "advertising",
    "banner",
    "popup",
    "interstitial",
  ]

  async analyzeSite(url: string): Promise<SiteAnalysis> {
    const analysis: SiteAnalysis = {
      url,
      threatLevel: 0,
      trackers: 0,
      ads: 0,
      malware: false,
      phishing: false,
      details: [],
      safeToVisit: true,
    }

    const lowerUrl = url.toLowerCase()

    for (const tracker of this.knownTrackers) {
      if (lowerUrl.includes(tracker)) {
        analysis.trackers++
        analysis.threatLevel += 1
        analysis.details.push(`متتبع معروف: ${tracker}`)
      }
    }

    for (const malware of this.knownMalware) {
      if (lowerUrl.includes(malware)) {
        analysis.malware = true
        analysis.threatLevel += 5
        analysis.details.push("موقع خطير معروف")
      }
    }

    if (this.detectPhishing(url)) {
      analysis.phishing = true
      analysis.threatLevel += 4
      analysis.details.push("احتمال موقع احتيال")
    }

    analysis.safeToVisit =
      analysis.threatLevel < SAFE_THRESHOLD &&
      !analysis.malware &&
      !analysis.phishing

    return analysis
  }

  private detectPhishing(url: string): boolean {
    const suspiciousPatterns = [
      /login.*verify/i,
      /secure.*update/i,
      /account.*confirm/i,
      /bank.*password/i,
    ]
    return suspiciousPatterns.some((pattern) => pattern.test(url))
  }

  async visitSafely(url: string): Promise<Web2VisitResult> {
    const analysis = await this.analyzeSite(url)
    const warnings: string[] = []

    if (!analysis.safeToVisit) {
      throw new Error(
        `الموقع ${url} غير آمن للزيارة: ${analysis.details.join(", ")}`,
      )
    }

    if (analysis.trackers > 0) {
      warnings.push(`تم حظر ${analysis.trackers} متتبع`)
    }

    if (analysis.threatLevel > 0) {
      warnings.push("يرجى الحذر - تم اكتشاف بعض المخاطر")
    }

    return {
      url,
      blocked: {
        trackers: analysis.trackers,
        ads: analysis.ads,
        scripts: 0,
      },
      warnings,
      safeMode: true,
      timestamp: Date.now(),
    }
  }

  /**
   * Suggest StarNet-native alternatives for a Web2 URL. Currently
   * returns a single placeholder result — a real implementation would
   * look up the service in the distributed app catalogue.
   */
  async findAlternatives(web2Url: string): Promise<SearchResult[]> {
    const domain = new URL(web2Url).hostname
    const serviceName = domain.replace("www.", "").split(".")[0]

    return [
      {
        id: `alt-${Date.now()}`,
        title: `بديل StarNet لـ ${serviceName}`,
        description: "خدمة مشابهة آمنة ولامركزية",
        url: `sgn://apps/${serviceName}-alternative`,
        source: "app-store",
        type: "app",
        author: {
          id: "starnet-team",
          name: "فريق StarNet",
          reputation: 100,
          flow: 10000,
        },
        metadata: {
          category: "alternatives",
          tags: ["بديل", "آمن", "لامركزي"],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        relevanceScore: 0.9,
        reputationScore: 1,
        flowScore: 1,
        finalScore: 0.95,
        trustScore: 1,
      },
    ]
  }
}

/** Process-wide singleton (legacy). */
export const web2Bridge = new Web2Bridge()
