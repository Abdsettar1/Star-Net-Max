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
import { appRegistry } from "../apps/registry"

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
   * Suggest StarNet-native alternatives for a Web2 URL by querying the
   * real `appRegistry`. Strategy:
   *
   *   1. Extract the second-level service name from the URL host
   *      (e.g. `www.facebook.com` → `facebook`).
   *   2. Map well-known Web2 service names to the closest StarNet
   *      category (e.g. `facebook` / `twitter` → `content`,
   *      `gmail` → `communication`, `dropbox` → `storage`, …).
   *   3. Look up matching apps by category and merge in any name /
   *      description matches via `searchApps(serviceName)`.
   *   4. Convert each manifest into a `SearchResult` keyed by the
   *      app id.
   */
  async findAlternatives(web2Url: string): Promise<SearchResult[]> {
    const domain = new URL(web2Url).hostname
    const serviceName = domain.replace("www.", "").split(".")[0].toLowerCase()

    const categoryByService: Record<string, string> = {
      facebook: "content",
      twitter: "content",
      x: "content",
      instagram: "content",
      tiktok: "content",
      youtube: "content",
      reddit: "content",
      medium: "content",
      whatsapp: "communication",
      telegram: "communication",
      messenger: "communication",
      signal: "communication",
      discord: "communication",
      slack: "communication",
      gmail: "communication",
      outlook: "communication",
      dropbox: "storage",
      gdrive: "storage",
      onedrive: "storage",
      icloud: "storage",
      paypal: "finance",
      venmo: "finance",
      cashapp: "finance",
      bitcoin: "finance",
    }

    const targetCategory = categoryByService[serviceName]
    const candidates = new Map<string, SearchResult>()

    const considerApp = (app: ReturnType<typeof appRegistry.getApp>) => {
      if (!app || candidates.has(app.id)) return
      candidates.set(app.id, {
        id: app.id,
        title: app.name,
        description: app.description,
        url: `sgn://apps/${app.id}`,
        source: "app-store",
        type: "app",
        author: {
          id: app.author.id,
          name: app.author.name,
          reputation: 100,
          flow: 10_000,
        },
        metadata: {
          category: app.category,
          tags: app.tags,
          createdAt: app.createdAt,
          updatedAt: app.updatedAt,
        },
        relevanceScore: 0.9,
        reputationScore: 1,
        flowScore: 1,
        finalScore: 0.9,
        trustScore: 1,
      })
    }

    if (targetCategory) {
      for (const app of appRegistry.getAppsByCategory(targetCategory)) {
        considerApp(app)
      }
    }
    for (const app of appRegistry.searchApps(serviceName)) {
      considerApp(app)
    }

    return Array.from(candidates.values())
  }
}

/** Process-wide singleton (legacy). */
export const web2Bridge = new Web2Bridge()
