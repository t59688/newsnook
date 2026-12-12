import { Parser } from 'htmlparser2'

import { inferImageDisplayRole } from './imageRole'
import type { Article } from './types'

const PLACEHOLDER_RE = /(?:\/images\/v2\/t\.png|spacer\.gif|lazy\.png|placeholder|1x1)\b/i

/** Only durable upstream image URLs belong in article metadata. */
export function previewImageUrl(value: unknown, baseUrl?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const raw = value.trim().replace(/&amp;/gi, '&')
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw, baseUrl)
    if (!/^https?:$/.test(url.protocol)) return undefined
    // Reader HTML can contain a local Web image proxy; list images choose their own transport.
    if (url.pathname === '/api/image' && url.searchParams.has('url')) {
      const original = new URL(url.searchParams.get('url')!)
      if (!/^https?:$/.test(original.protocol)) return undefined
      return previewImageUrl(original.href)
    }
    if (PLACEHOLDER_RE.test(url.href)) return undefined
    if (/\.(?:pdf|zip|docx?|xlsx?|mp[34]|m4[av]|webm|ogg|wav)(?:$|[?#])/i.test(url.href)) return undefined
    return url.href
  } catch { return undefined }
}

export function firstImageIn(html: string, baseUrl?: string, excludedUrl?: string): string | undefined {
  if (!/<img\b/i.test(html)) return undefined
  let result: string | undefined
  let templateDepth = 0
  // Same tokenization settings as LinkeDOM. querySelectorAll intentionally
  // excludes descendants of template elements, including nested templates.
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'template') { templateDepth++; return }
      if (templateDepth || name !== 'img') return
      const img = {getAttribute: (key: string) => Object.prototype.hasOwnProperty.call(attributes, key) ? attributes[key] : null}
      result = coverFromImage(img, baseUrl, excludedUrl)
      if (result) parser.pause()
    },
    onclosetag(name) { if (name === 'template') templateDepth-- },
  }, {lowerCaseAttributeNames: false, decodeEntities: true, xmlMode: false})
  parser.end(html)
  return result
}

function coverFromImage(img: Pick<Element,'getAttribute'>, baseUrl?: string, excludedUrl?: string): string | undefined {
  if (img.getAttribute('data-reader-role') === 'badge' || inferImageDisplayRole(img) !== 'content') return undefined
  for (const name of ['data-src', 'data-original', 'data-lazy-src', 'data-actualsrc', 'data-url', 'data-preview', 'src', 'data-srcset', 'srcset']) {
    const raw = img.getAttribute(name)
    const candidates = name.endsWith('srcset') ? (raw ?? '').split(',').map((part) => part.trim().split(/\s+/)[0]) : [raw]
    for (const candidate of candidates) {
      const url = previewImageUrl(candidate, baseUrl)
      if (url && url !== excludedUrl) return url
    }
  }
  const advance = img.getAttribute('data-advance')
  if (advance) {
    try {
      const entries = JSON.parse(atob(advance)) as Array<{ Url?: string; url?: string }>
      for (const entry of entries) {
        const url = previewImageUrl(entry.Url || entry.url, baseUrl)
        if (url && url !== excludedUrl) return url
      }
    } catch { /* Ignore malformed lazy image payloads. */ }
  }
  return undefined
}

/** Enrich missing covers without mutating the article or replacing an upstream cover. */
export function withArticlePreviewImage(article: Article, html: string, image?: string): Article {
  if (article.image) return article
  const cover = previewImageUrl(image, article.originUrl) ?? firstImageIn(html, article.originUrl)
  return cover ? { ...article, image: cover } : article
}

/** A syndicated story may declare the exact same image in list metadata and
 * inside its body. Keep the author's inline order instead of duplicating it
 * as a leading hero. Other cover images retain their normal placement. */
export function shouldRenderStandaloneCover(image: string | undefined, html: string, baseUrl: string): boolean {
  const cover = previewImageUrl(image, baseUrl)
  return Boolean(cover) && firstImageIn(html, baseUrl) !== cover
}
