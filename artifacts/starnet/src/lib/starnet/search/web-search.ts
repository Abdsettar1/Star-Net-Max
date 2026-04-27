/**
 * Real web search adapter for the in-browser StarNet browser.
 *
 * Strategy
 * ────────
 * 1. **URL detection** — if the user typed something that looks like a
 *    domain or URL, surface a "go to site" result so they can navigate
 *    directly without depending on any external service.
 *
 * 2. **Curated catalog** — a hand-maintained bilingual mapping of
 *    well-known sites (Wikipedia, GitHub, Google, YouTube, Twitter,
 *    Aljazeera, BBC Arabic, …). This guarantees high-quality results
 *    for the most common queries even when the network is slow.
 *
 * 3. **Wikipedia REST** — for everything else, query the Wikipedia
 *    OpenSearch endpoint. It supports CORS via `origin=*`, returns
 *    JSON natively, and responds in the language detected from the
 *    query (Arabic for Arabic queries, English otherwise). This gives
 *    us real, live web results without keys, proxies, or scraping.
 *
 * The adapter is deliberately decoupled from `smart-search` — it can
 * be reused by the standalone search page, the address bar, and any
 * future widgets without dragging the whole search engine along.
 */

import { logger } from "../core"

export interface WebSearchResult {
  /** Stable id usable as a React key. */
  id: string
  title: string
  /** One-line summary, plain text. */
  description: string
  url: string
  /** Domain/host part of the URL, useful for badges. */
  source: string
  /** Higher = better. Normalised 0–1. */
  score: number
  /** Origin of the result, useful for icons/badges. */
  provider: "direct" | "catalog" | "wikipedia"
  language?: "ar" | "en"
}

/* ──────────────────────────────────────────────────────────────── */
/* Detection helpers                                                */
/* ──────────────────────────────────────────────────────────────── */

const ARABIC_RE = /[\u0600-\u06FF]/
const URL_LIKE_RE = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/.*)?$/i

function detectLanguage(query: string): "ar" | "en" {
  return ARABIC_RE.test(query) ? "ar" : "en"
}

function tryParseDirectUrl(query: string): WebSearchResult | null {
  const trimmed = query.trim()
  if (!URL_LIKE_RE.test(trimmed)) return null
  const withScheme = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  return {
    id: `direct-${url.hostname}`,
    title: url.hostname,
    description: `زيارة الموقع مباشرة عبر بوابة StarNet الآمنة`,
    url: withScheme,
    source: url.hostname,
    score: 1,
    provider: "direct",
  }
}

/* ──────────────────────────────────────────────────────────────── */
/* Curated bilingual catalog                                        */
/* ──────────────────────────────────────────────────────────────── */

interface CatalogEntry {
  url: string
  title: string
  titleAr?: string
  description: string
  descriptionAr?: string
  /** Bilingual keywords (lowercase). Match is substring-based. */
  keywords: string[]
}

const CATALOG: CatalogEntry[] = [
  {
    url: "https://www.google.com",
    title: "Google Search",
    titleAr: "بحث جوجل",
    description: "World's most popular search engine.",
    descriptionAr: "أشهر محرك بحث في العالم.",
    keywords: ["google", "جوجل", "بحث", "search engine"],
  },
  {
    url: "https://www.youtube.com",
    title: "YouTube",
    titleAr: "يوتيوب",
    description: "Watch and share videos worldwide.",
    descriptionAr: "شاهد وشارك مقاطع الفيديو حول العالم.",
    keywords: ["youtube", "يوتيوب", "فيديو", "videos"],
  },
  {
    url: "https://github.com",
    title: "GitHub",
    titleAr: "غيت هاب",
    description: "Where the world builds software.",
    descriptionAr: "منصة استضافة الأكواد والتعاون البرمجي.",
    keywords: ["github", "git", "code", "كود", "برمجة", "open source"],
  },
  {
    url: "https://en.wikipedia.org",
    title: "Wikipedia",
    titleAr: "ويكيبيديا",
    description: "The free online encyclopedia.",
    descriptionAr: "الموسوعة الحرة على الإنترنت.",
    keywords: ["wikipedia", "ويكيبيديا", "موسوعة", "encyclopedia"],
  },
  {
    url: "https://twitter.com",
    title: "X (Twitter)",
    titleAr: "إكس (تويتر)",
    description: "Real-time news and conversations.",
    descriptionAr: "أخبار ومحادثات في الزمن الحقيقي.",
    keywords: ["twitter", "تويتر", "x.com", "إكس"],
  },
  {
    url: "https://www.facebook.com",
    title: "Facebook",
    titleAr: "فيسبوك",
    description: "Connect with friends and family.",
    descriptionAr: "تواصل مع الأصدقاء والعائلة.",
    keywords: ["facebook", "فيسبوك", "fb"],
  },
  {
    url: "https://www.instagram.com",
    title: "Instagram",
    titleAr: "إنستغرام",
    description: "Photo and video sharing platform.",
    descriptionAr: "منصة لمشاركة الصور والفيديوهات.",
    keywords: ["instagram", "إنستغرام", "انستقرام", "ig"],
  },
  {
    url: "https://www.aljazeera.net",
    title: "Al Jazeera",
    titleAr: "الجزيرة",
    description: "Arabic news network.",
    descriptionAr: "قناة إخبارية عربية.",
    keywords: ["aljazeera", "الجزيرة", "أخبار", "news"],
  },
  {
    url: "https://www.bbc.com/arabic",
    title: "BBC Arabic",
    titleAr: "بي بي سي عربي",
    description: "BBC News in Arabic.",
    descriptionAr: "أخبار بي بي سي بالعربية.",
    keywords: ["bbc", "بي بي سي", "أخبار"],
  },
  {
    url: "https://www.reuters.com",
    title: "Reuters",
    titleAr: "رويترز",
    description: "International news agency.",
    descriptionAr: "وكالة أنباء عالمية.",
    keywords: ["reuters", "رويترز", "أخبار", "news"],
  },
  {
    url: "https://stackoverflow.com",
    title: "Stack Overflow",
    titleAr: "ستاك أوفرفلو",
    description: "Q&A site for programmers.",
    descriptionAr: "موقع أسئلة وأجوبة للمبرمجين.",
    keywords: ["stackoverflow", "stack overflow", "ستاك", "برمجة", "programming"],
  },
  {
    url: "https://developer.mozilla.org",
    title: "MDN Web Docs",
    titleAr: "موسوعة مطوري الويب",
    description: "Reference for web technologies.",
    descriptionAr: "مرجع شامل لتقنيات الويب.",
    keywords: ["mdn", "mozilla", "javascript", "html", "css", "ويب"],
  },
  {
    url: "https://www.amazon.com",
    title: "Amazon",
    titleAr: "أمازون",
    description: "Online shopping marketplace.",
    descriptionAr: "متجر تسوق إلكتروني عالمي.",
    keywords: ["amazon", "أمازون", "تسوق", "shopping"],
  },
  {
    url: "https://maps.google.com",
    title: "Google Maps",
    titleAr: "خرائط جوجل",
    description: "Navigation, maps, and places.",
    descriptionAr: "خرائط وملاحة ومعالم.",
    keywords: ["maps", "خرائط", "navigation", "ملاحة"],
  },
  {
    url: "https://gmail.com",
    title: "Gmail",
    titleAr: "جيميل",
    description: "Free email service by Google.",
    descriptionAr: "خدمة بريد إلكتروني مجانية من جوجل.",
    keywords: ["gmail", "جيميل", "بريد", "email"],
  },
  {
    url: "https://chat.openai.com",
    title: "ChatGPT",
    titleAr: "شات جي بي تي",
    description: "AI chatbot from OpenAI.",
    descriptionAr: "روبوت محادثة بالذكاء الاصطناعي من OpenAI.",
    keywords: ["chatgpt", "openai", "ai", "ذكاء اصطناعي", "شات"],
  },
  {
    url: "https://www.netflix.com",
    title: "Netflix",
    titleAr: "نتفليكس",
    description: "Movies and TV shows streaming.",
    descriptionAr: "بث الأفلام والمسلسلات.",
    keywords: ["netflix", "نتفليكس", "أفلام", "مسلسلات", "movies"],
  },
  {
    url: "https://www.linkedin.com",
    title: "LinkedIn",
    titleAr: "لينكد إن",
    description: "Professional networking platform.",
    descriptionAr: "منصة التواصل المهني.",
    keywords: ["linkedin", "لينكد إن", "وظائف", "jobs"],
  },
  {
    url: "https://duckduckgo.com",
    title: "DuckDuckGo",
    titleAr: "دك دك جو",
    description: "Privacy-focused search engine.",
    descriptionAr: "محرك بحث يحترم الخصوصية.",
    keywords: ["duckduckgo", "ddg", "خصوصية", "privacy", "search"],
  },
  {
    url: "https://archive.org",
    title: "Internet Archive",
    titleAr: "أرشيف الإنترنت",
    description: "Free books, movies, and the Wayback Machine.",
    descriptionAr: "مكتبة رقمية مجانية وآلة العودة بالزمن.",
    keywords: ["archive", "أرشيف", "wayback"],
  },
]

function searchCatalog(query: string, lang: "ar" | "en"): WebSearchResult[] {
  const q = query.toLowerCase().trim()
  if (!q) return []
  const matches: Array<{ entry: CatalogEntry; score: number }> = []
  for (const entry of CATALOG) {
    let score = 0
    for (const kw of entry.keywords) {
      if (kw === q) score += 1
      else if (kw.includes(q) || q.includes(kw)) score += 0.6
    }
    if (score > 0) matches.push({ entry, score })
  }
  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ entry, score }) => ({
      id: `catalog-${entry.url}`,
      title: lang === "ar" ? entry.titleAr ?? entry.title : entry.title,
      description:
        lang === "ar"
          ? entry.descriptionAr ?? entry.description
          : entry.description,
      url: entry.url,
      source: new URL(entry.url).hostname,
      score: Math.min(1, 0.7 + score * 0.1),
      provider: "catalog" as const,
      language: lang,
    }))
}

/* ──────────────────────────────────────────────────────────────── */
/* Wikipedia OpenSearch                                             */
/* ──────────────────────────────────────────────────────────────── */

interface WikipediaOpenSearchResponse {
  0: string // query
  1: string[] // titles
  2: string[] // descriptions
  3: string[] // urls
}

async function searchWikipedia(
  query: string,
  lang: "ar" | "en",
  signal?: AbortSignal,
): Promise<WebSearchResult[]> {
  const endpoint =
    lang === "ar"
      ? "https://ar.wikipedia.org/w/api.php"
      : "https://en.wikipedia.org/w/api.php"
  const params = new URLSearchParams({
    action: "opensearch",
    format: "json",
    origin: "*",
    limit: "10",
    search: query,
  })
  try {
    const res = await fetch(`${endpoint}?${params.toString()}`, {
      signal,
      headers: { Accept: "application/json" },
    })
    if (!res.ok) return []
    const data = (await res.json()) as WikipediaOpenSearchResponse
    const titles = data[1] ?? []
    const descriptions = data[2] ?? []
    const urls = data[3] ?? []
    return titles.map((title, i) => ({
      id: `wiki-${urls[i] ?? title}`,
      title,
      description:
        descriptions[i]?.trim() ||
        (lang === "ar"
          ? "مقالة من ويكيبيديا"
          : "Wikipedia article"),
      url: urls[i] ?? `${endpoint.replace("/w/api.php", "/wiki")}/${encodeURIComponent(title)}`,
      source: new URL(endpoint).hostname,
      score: Math.max(0.3, 0.9 - i * 0.05),
      provider: "wikipedia" as const,
      language: lang,
    }))
  } catch (err) {
    if ((err as { name?: string }).name === "AbortError") return []
    logger.log("WARN", "WebSearch", "Wikipedia query failed", err)
    return []
  }
}

/* ──────────────────────────────────────────────────────────────── */
/* Public API                                                       */
/* ──────────────────────────────────────────────────────────────── */

export interface WebSearchOptions {
  /** Per-call abort signal so the UI can cancel slow searches. */
  signal?: AbortSignal
  /** Hard cap on the number of results returned. */
  maxResults?: number
}

/**
 * Run a real, live web search. Returns ranked results combining
 * direct URL detection, the curated catalog, and Wikipedia.
 */
export async function searchWeb(
  query: string,
  options: WebSearchOptions = {},
): Promise<WebSearchResult[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const lang = detectLanguage(trimmed)
  const direct = tryParseDirectUrl(trimmed)
  const catalog = searchCatalog(trimmed, lang)
  const wiki = await searchWikipedia(trimmed, lang, options.signal)

  // Deduplicate by URL/host while preserving the highest-scoring entry.
  const merged = new Map<string, WebSearchResult>()
  if (direct) merged.set(direct.url, direct)
  for (const r of [...catalog, ...wiki]) {
    const key = r.url.toLowerCase()
    const existing = merged.get(key)
    if (!existing || existing.score < r.score) merged.set(key, r)
  }

  const sorted = Array.from(merged.values()).sort((a, b) => b.score - a.score)
  return sorted.slice(0, options.maxResults ?? 15)
}
