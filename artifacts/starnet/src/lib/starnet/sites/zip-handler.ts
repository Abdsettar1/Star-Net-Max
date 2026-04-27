/**
 * ZIP handler — extracts a site bundle into in-memory files and assembles
 * a self-contained, sandbox-safe HTML document by inlining every relative
 * asset reference as a data: URI.
 *
 * The output is fed to <iframe srcdoc> with sandbox="allow-scripts allow-forms"
 * (NOT allow-same-origin), giving us full Tor-style isolation.
 */

import JSZip from "jszip"
import type { SiteFiles } from "./types"

const TEXT_MIMES: Record<string, string> = {
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "application/javascript",
  mjs: "application/javascript",
  json: "application/json",
  txt: "text/plain",
  xml: "application/xml",
  svg: "image/svg+xml",
}

const BINARY_MIMES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
}

function extOf(path: string): string {
  const dot = path.lastIndexOf(".")
  if (dot < 0) return ""
  return path.slice(dot + 1).toLowerCase()
}

function mimeFor(path: string): { mime: string; isText: boolean } {
  const ext = extOf(path)
  if (TEXT_MIMES[ext]) return { mime: TEXT_MIMES[ext], isText: true }
  if (BINARY_MIMES[ext]) return { mime: BINARY_MIMES[ext], isText: false }
  return { mime: "application/octet-stream", isText: false }
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  return arrayBufferToBase64(buf)
}

export function base64ToBlob(b64: string, mime = "application/zip"): Blob {
  return new Blob([base64ToArrayBuffer(b64)], { type: mime })
}

export interface ZipExtractionResult {
  files: SiteFiles
  textCorpus: string // for ValueEngine analysis
  hasIndex: boolean
}

export async function extractZip(zipBlob: Blob): Promise<ZipExtractionResult> {
  const zip = await JSZip.loadAsync(zipBlob)
  const files: SiteFiles["files"] = new Map()
  let totalBytes = 0
  const textParts: string[] = []
  let hasIndex = false

  const entries = Object.keys(zip.files)
  // strip a single common top-level folder if present
  const topSegments = new Set(
    entries
      .filter((p) => p.includes("/"))
      .map((p) => p.split("/")[0])
      .filter(Boolean),
  )
  const allUnderOne = topSegments.size === 1 && entries.every((p) => p.startsWith([...topSegments][0] + "/") || p === [...topSegments][0] + "/")
  const stripPrefix = allUnderOne ? [...topSegments][0] + "/" : ""

  for (const [rawPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    const path = (stripPrefix && rawPath.startsWith(stripPrefix) ? rawPath.slice(stripPrefix.length) : rawPath).replace(/^\/+/, "")
    if (!path || path.startsWith(".")) continue

    const { mime, isText } = mimeFor(path)
    if (isText) {
      const text = await entry.async("text")
      files.set(path, { content: text, mime, isText: true })
      totalBytes += text.length
      // collect non-css-only content for value scanning
      if (extOf(path) !== "css") textParts.push(text)
    } else {
      const buf = await entry.async("arraybuffer")
      files.set(path, { content: buf, mime, isText: false })
      totalBytes += buf.byteLength
    }

    if (path.toLowerCase() === "index.html") hasIndex = true
  }

  if (!hasIndex) throw new Error("الموقع يجب أن يحتوي على index.html في الجذر")

  return {
    files: { index: "index.html", files, totalBytes },
    textCorpus: textParts.join("\n\n"),
    hasIndex,
  }
}

function toDataUri(file: { content: string | ArrayBuffer; mime: string; isText: boolean }): string {
  if (file.isText) {
    const encoded = btoa(unescape(encodeURIComponent(file.content as string)))
    return `data:${file.mime};base64,${encoded}`
  }
  return `data:${file.mime};base64,${arrayBufferToBase64(file.content as ArrayBuffer)}`
}

function normalizePath(base: string, rel: string): string {
  if (!rel || rel.startsWith("data:") || rel.startsWith("http:") || rel.startsWith("https:") || rel.startsWith("//") || rel.startsWith("#") || rel.startsWith("mailto:") || rel.startsWith("javascript:")) {
    return rel
  }
  const baseSegs = base.split("/").slice(0, -1)
  const relSegs = rel.replace(/^\/+/, "").split("/")
  const out: string[] = [...baseSegs]
  for (const seg of relSegs) {
    if (seg === "." || seg === "") continue
    if (seg === "..") out.pop()
    else out.push(seg)
  }
  return out.join("/")
}

const ATTR_RE = /\b(href|src)\s*=\s*("([^"]*)"|'([^']*)')/gi
const URL_FN_RE = /url\(\s*("([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi
const SRCSET_RE = /\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi

/**
 * Inline a text resource (HTML or CSS) by replacing relative asset
 * references with data: URIs resolved from the in-memory file map.
 */
function inlineTextResource(content: string, ownPath: string, files: SiteFiles["files"], depth: number): string {
  if (depth > 3) return content // safety: avoid pathological recursion

  let out = content.replace(ATTR_RE, (full, attr, _quoted, dq, sq) => {
    const ref = (dq ?? sq ?? "").trim()
    if (!ref) return full
    const resolved = normalizePath(ownPath, ref.split("?")[0].split("#")[0])
    if (!resolved || resolved === ref) return full
    const target = files.get(resolved)
    if (!target) return full
    let value: string
    if (target.isText && (target.mime === "text/css" || target.mime === "application/javascript")) {
      const inlined = target.mime === "text/css"
        ? inlineTextResource(target.content as string, resolved, files, depth + 1)
        : (target.content as string)
      const reEncoded = btoa(unescape(encodeURIComponent(inlined)))
      value = `data:${target.mime};base64,${reEncoded}`
    } else {
      value = toDataUri(target)
    }
    return `${attr}="${value}"`
  })

  // CSS url(...) references
  out = out.replace(URL_FN_RE, (full, _g, dq, sq, bare) => {
    const ref = (dq ?? sq ?? bare ?? "").trim()
    if (!ref) return full
    const resolved = normalizePath(ownPath, ref.split("?")[0].split("#")[0])
    const target = files.get(resolved)
    if (!target) return full
    return `url("${toDataUri(target)}")`
  })

  // srcset (responsive images)
  out = out.replace(SRCSET_RE, (full, _q, dq, sq) => {
    const raw = dq ?? sq ?? ""
    const rewritten = raw
      .split(",")
      .map((part: string) => {
        const trimmed = part.trim()
        const [url, ...rest] = trimmed.split(/\s+/)
        const resolved = normalizePath(ownPath, url.split("?")[0])
        const target = files.get(resolved)
        if (!target) return trimmed
        return `${toDataUri(target)}${rest.length ? " " + rest.join(" ") : ""}`
      })
      .join(", ")
    return `srcset="${rewritten}"`
  })

  return out
}

const SECURITY_HEADER = `
<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' data:; style-src 'self' 'unsafe-inline' data:; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';">
<base target="_blank">
<style>html,body{margin:0;font-family:system-ui,sans-serif}</style>
`

export function buildSandboxDocument(siteFiles: SiteFiles, requestedPath = ""): string {
  const path = (requestedPath || siteFiles.index).replace(/^\/+/, "") || siteFiles.index
  const target = siteFiles.files.get(path) || siteFiles.files.get(siteFiles.index)
  if (!target) {
    return `<!doctype html><meta charset="utf-8"><title>Not Found</title><body style="font-family:sans-serif;color:#999;background:#0a0f18;padding:2rem">404 — ${path}</body>`
  }

  if (!target.isText || target.mime !== "text/html") {
    // serve a non-html resource standalone
    return `<!doctype html><meta charset="utf-8"><body style="margin:0"><iframe src="${toDataUri(target)}" style="border:0;width:100vw;height:100vh"></iframe></body>`
  }

  const inlined = inlineTextResource(target.content as string, path, siteFiles.files, 0)
  // inject our security header right after <head> or at the top
  if (/<head[^>]*>/i.test(inlined)) {
    return inlined.replace(/<head[^>]*>/i, (m) => `${m}${SECURITY_HEADER}`)
  }
  return SECURITY_HEADER + inlined
}
