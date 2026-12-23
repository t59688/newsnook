import { catalogDocument } from './extractors/domCards'
import { cleanSummaryText } from '../../lib/cleanSummary'
import { normalizeCatalogTitle, stripTags } from './normalize'

export interface WebCatalogDetailMeta {
  title?: string
  synopsis?: string
  poster?: string
  rating?: string
  year?: string
  area?: string
  category?: string
  language?: string
  status?: string
  director?: string
  actors?: string
}

const SEO_NOISE_RE = /(?:努努影院|免费高清|支持手机观看|免费在线播放|高清完整|免费无广告|在线观看|高清全集|华人OK影院|电影网站|在线视频|资源由.*收集而来)/i

function cleanSeoTitle(raw: string): string {
  let text = normalizeCatalogTitle(stripTags(raw))
    .replace(/\s*-\s*全\d+集.*$/i, '')
    .replace(/《([^》]+)》.*$/, '$1')
    .trim()
  // Strip common underscore-delimited SEO suffixes (e.g. "第二个信号_日韩剧_共8集_XX影视_免费在线播放").
  if (text.includes('_')) {
    const parts = text.split('_').map((p) => p.trim()).filter(Boolean)
    if (parts.length >= 2 && /免费|在线|播放|高清|全集|影视|影院|电影网站|共\d+集|日韩剧|国产剧|欧美剧|动漫|综艺/i.test(parts.slice(1).join('_'))) {
      text = parts[0]
    }
  }
  return text.trim()
}

function titleFromTag(pageHtml: string): string | undefined {
  const book = pageHtml.match(/<title>\s*《([^》]+)》/i)?.[1]
  if (book) return normalizeCatalogTitle(book)
  const tag = pageHtml.match(/<title>([^<]+)/i)?.[1]
  if (!tag) return undefined
  const head = tag.split(/全集在线观看|线上看|高清在线观看|[|]/)[0]?.trim() ?? ''
  const cleaned = cleanSeoTitle(head.replace(/^《|》$/g, ''))
  return cleaned || undefined
}

function cleanSynopsisCandidate(raw: string | undefined, title?: string): string | undefined {
  if (!raw) return undefined
  let text = stripTags(raw).replace(/\s+/g, ' ').trim()
  // Extract substring after the last explicit synopsis marker if wrapped in SEO intro text.
  const marker = text.match(/(?:《[^》]+》\s*)?(?:剧情简介|内容简介|剧情|简介)[：:]\s*([\s\S]+)$/)
  if (marker?.[1]) text = marker[1].trim()
  text = text.replace(/^(?:资源由[^。！!]*[。！!]\s*)/, '').trim()
  text = cleanSummaryText(text, title)
  if (!text) return undefined
  // Remove leading/trailing boilerplate sentences.
  text = text.replace(/[^。！？!?\n]*(?:为您提供|免费无广告|支持手机观看|免费高清|收集而来)[^。！？!?\n]*[。！？!?]?/g, '').trim()
  if (text) text = normalizeCatalogTitle(text)
  if (title && text === title) return undefined
  if (text && text.length > 360) text = `${text.slice(0, 357)}…`
  return text && text.length >= 12 ? text : undefined
}

function normalizeFieldValue(raw: string | undefined, max = 90): string | undefined {
  if (!raw) return undefined
  const text = stripTags(raw)
    .replace(/\s+/g, ' ')
    .replace(/^[:：\s/|,，、]+|[:：\s/|,，、]+$/g, '')
    .trim()
  if (!text || text.length > max || /^(?:未知|暂无|不详|-+|\/+)$/.test(text)) return undefined
  return text
}

function extractLabeledFields(document: Document): Partial<Record<keyof WebCatalogDetailMeta, string>> {
  const result: Partial<Record<keyof WebCatalogDetailMeta, string>> = {}
  const assign = (key: keyof WebCatalogDetailMeta, raw: string | undefined, max = 90) => {
    if (result[key]) return
    const value = normalizeFieldValue(raw, max)
    if (!value) return
    if (key === 'rating') {
      const m = value.match(/(\d+(?:\.\d+)?)/)
      if (!m) return
      const num = Number(m[1])
      if (!Number.isFinite(num) || num <= 0 || num > 10) return
      result.rating = m[1]
      return
    }
    if (key === 'year') {
      const m = value.match(/((?:19|20)\d{2})/)
      if (m) result.year = m[1]
      return
    }
    result[key] = value
  }

  const labelMap: { key: keyof WebCatalogDetailMeta; re: RegExp; max?: number }[] = [
    { key: 'director', re: /^导演[：:]?\s*/ },
    { key: 'actors', re: /^(?:主演|演员)[：:]?\s*/, max: 140 },
    { key: 'category', re: /^(?:类型|分类|题材)[：:]?\s*/, max: 40 },
    { key: 'area', re: /^(?:发行地区|国家\/地区|地区|国家)[：:]?\s*/, max: 32 },
    { key: 'language', re: /^(?:影片对白|对白|语言)[：:]?\s*/, max: 24 },
    { key: 'year', re: /^(?:上映年份|上映时间|年份|年代|上映)[：:]?\s*/, max: 24 },
    { key: 'status', re: /^(?:更新状态|连载状态|状态|更新)[：:]?\s*/, max: 32 },
    { key: 'rating', re: /^(?:豆瓣评分|评分)[：:]?\s*/, max: 16 },
  ]

  // Pass 1: inline labeled pairs inside compact metadata rows (handles multi-field rows like "类型：动作 发行地区：中国").
  const combinedLabelRe = /(?:导演|主演|演员|编剧|类型|分类|题材|发行地区|国家\/地区|地区|国家|影片对白|对白|语言|上映年份|上映时间|年份|年代|上映|更新状态|连载状态|状态|更新|豆瓣评分|评分|别名|又名|英文名|片长|时长|首播|集数|总集数|制片)[：:]/g
  for (const el of document.querySelectorAll('li, p, div, dd')) {
    if (el.children.length > 16) continue
    const text = stripTags(el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!text || text.length > 260 || !/[：:]/.test(text)) continue
    const matches = [...text.matchAll(combinedLabelRe)]
    if (!matches.length) continue
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i]
      const start = (m.index ?? 0) + m[0].length
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length
      const val = text.slice(start, end).trim()
      if (!val) continue
      for (const rule of labelMap) {
        if (rule.re.test(m[0])) {
          assign(rule.key, val, rule.max)
          break
        }
      }
    }
  }

  // Pass 2: schema microdata rating.
  const ratingEl = document.querySelector('[itemprop="ratingValue"]')
  if (ratingEl) assign('rating', ratingEl.getAttribute('content') || ratingEl.textContent || undefined)

  return result
}

function extractSynopsisFromDom(document: Document, title?: string): string | undefined {
  for (const sel of [
    '.product-excerpt',
    '.slide-info-desc',
    '.vod_content',
    '.detail-content',
    '[itemprop="description"]',
    '.detail-intro',
    '.module-info-introduction-content',
    '.sketch',
  ]) {
    for (const el of document.querySelectorAll(sel)) {
      const raw = stripTags(el.textContent || '').replace(/\s+/g, ' ').trim()
      if (/^(?:导演|主演|演员|类型|地区|语言|年份|上映|状态|更新|评分)[：:]/.test(raw) && !/(?:剧情简介|内容简介|剧情|简介)[：:]/.test(raw)) {
        continue
      }
      const text = cleanSynopsisCandidate(raw, title)
      if (text && !SEO_NOISE_RE.test(text) && !/^(?:导演|主演|演员|类型|地区|语言)[：:]/.test(text)) return text
    }
  }

  for (const el of document.querySelectorAll('p, div')) {
    if (el.children.length > 4) continue
    const raw = stripTags(el.textContent || '').replace(/\s+/g, ' ').trim()
    if (raw.length < 20 || raw.length > 800) continue
    if (/^(?:剧情简介|内容简介|剧情|简介)[：:]/.test(raw)) {
      const cleaned = cleanSynopsisCandidate(raw, title)
      if (cleaned) return cleaned
    }
  }
  return undefined
}

function extractPosterFromDom(document: Document, pageUrl?: string): string | undefined {
  const candidates: (string | null | undefined)[] = [
    document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    document.querySelector('img[itemprop="image"]')?.getAttribute('data-original'),
    document.querySelector('img[itemprop="image"]')?.getAttribute('src'),
    document.querySelector('.module-info-poster img, .stui-content__thumb img, .myui-content__thumb img, .detail-pic img, .video-pic img')?.getAttribute('data-original'),
    document.querySelector('.module-info-poster img, .stui-content__thumb img, .myui-content__thumb img, .detail-pic img, .video-pic img')?.getAttribute('src'),
  ]
  for (const raw of candidates) {
    if (!raw || /^data:/i.test(raw.trim())) continue
    const trimmed = raw.trim()
    if (/^https?:\/\//i.test(trimmed)) return trimmed
    if (pageUrl) {
      try {
        return new URL(trimmed, pageUrl).href
      } catch {
        continue
      }
    }
  }
  return undefined
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function extractWebCatalogDetailMeta(pageHtml: string, pageUrl?: string): WebCatalogDetailMeta {
  const document = catalogDocument(pageHtml)
  let structured: {
    name?: string
    headline?: string
    description?: string
    image?: string | string[]
    datePublished?: string
    aggregateRating?: { ratingValue?: string | number }
  } | undefined
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const root = JSON.parse(script.textContent || '')
      const nodes = Array.isArray(root) ? root : [root, ...(Array.isArray(root['@graph']) ? root['@graph'] : [])]
      structured = nodes.find((node) =>
        /^(?:Article|NewsArticle|BlogPosting|VideoObject|Movie|TVSeries)$/.test(String(node?.['@type'])),
      )
      if (structured) break
    } catch { /* Malformed structured metadata must not block reading. */ }
  }

  const fromTag = titleFromTag(pageHtml)
  const h1Node = document.querySelector('main h1, article h1, h1.product-title, h1:not(.navbar-brand)')
  const h1Clean = h1Node?.textContent
    ? cleanSeoTitle(h1Node.textContent.replace(/\s*\(\d{4}\)\s*$/, ''))
    : undefined
  const semanticTitle =
    structured?.headline ||
    structured?.name ||
    document.querySelector('meta[property="og:title"], meta[name="twitter:title"]')?.getAttribute('content')

  let title = fromTag || h1Clean
  if (typeof semanticTitle === 'string' && semanticTitle.trim()) {
    const cleanedSemantic = cleanSeoTitle(semanticTitle).slice(0, 200)
    if (cleanedSemantic && cleanedSemantic.length >= 2) title = cleanedSemantic
  }
  if (!title || title.length < 2) title = fromTag

  const fields = extractLabeledFields(document)
  if (!fields.rating && structured?.aggregateRating?.ratingValue != null) {
    const val = Number(structured.aggregateRating.ratingValue)
    if (Number.isFinite(val) && val > 0 && val <= 10) fields.rating = String(val)
  }
  if (!fields.year && structured?.datePublished) {
    const m = structured.datePublished.match(/((?:19|20)\d{2})/)
    if (m) fields.year = m[1]
  }
  if (!fields.year) {
    const yearInTitle = (h1Node?.textContent || '').match(/\(((?:19|20)\d{2})\)/)
    if (yearInTitle) fields.year = yearInTitle[1]
  }

  const synopsis =
    extractSynopsisFromDom(document, title) ||
    cleanSynopsisCandidate(structured?.description, title) ||
    cleanSynopsisCandidate(
      document.querySelector('meta[property="og:description"], meta[name="description"]')?.getAttribute('content') || undefined,
      title,
    )

  const jsonImage = Array.isArray(structured?.image) ? structured?.image[0] : structured?.image
  const poster =
    (typeof jsonImage === 'string' && /^https?:\/\//i.test(jsonImage) ? jsonImage : undefined) ||
    extractPosterFromDom(document, pageUrl)

  return {
    title: title && title.length >= 2 ? title : undefined,
    synopsis,
    poster,
    ...fields,
  }
}

/**
 * Emits sanitized semantic HTML for structured CMS detail metadata (chips, cast, director, synopsis).
 */
export function catalogDetailCardHtml(meta: WebCatalogDetailMeta): string {
  const chips = [
    meta.rating ? `<span data-reader-role="catalog-rating">★ ${escapeHtml(meta.rating)}</span>` : '',
    meta.year ? `<span>${escapeHtml(meta.year)}</span>` : '',
    meta.area ? `<span>${escapeHtml(meta.area)}</span>` : '',
    meta.category ? `<span>${escapeHtml(meta.category)}</span>` : '',
    meta.language ? `<span>${escapeHtml(meta.language)}</span>` : '',
    meta.status ? `<span>${escapeHtml(meta.status)}</span>` : '',
  ].filter(Boolean)

  const credits = [
    meta.director ? `<div><strong>导演</strong><span>${escapeHtml(meta.director)}</span></div>` : '',
    meta.actors ? `<div><strong>主演</strong><span>${escapeHtml(meta.actors)}</span></div>` : '',
  ].filter(Boolean)

  if (!chips.length && !credits.length && !meta.synopsis) return ''

  const chipsHtml = chips.length ? `<div data-reader-role="catalog-chips">${chips.join('')}</div>` : ''
  const creditsHtml = credits.length ? `<div data-reader-role="catalog-credits">${credits.join('')}</div>` : ''
  const synHtml = meta.synopsis ? `<p data-reader-role="catalog-synopsis">${escapeHtml(meta.synopsis)}</p>` : ''

  return `<section data-reader-role="catalog-detail">${chipsHtml}${creditsHtml}${synHtml}</section>`
}
