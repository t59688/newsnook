import type { CoverDesign } from './libraryDesign'

export const bookFormats = ['epub', 'pdf', 'txt', 'md'] as const
export type BookFormat = (typeof bookFormats)[number]
export type ReadingPlace = { section: number; fraction: number; textOffset?: number }
export type Book = {
  id: string; name: string; title: string; author?: string; format: BookFormat; size: number
  importedAt: number; openedAt?: number; favorite?: boolean; shelf?: string; progress: number; place: ReadingPlace
  cover?: Blob; coverDesign?: CoverDesign; coverChecked?: boolean; coverRevision?: number
}
export type MarkColor = 'amber' | 'jade' | 'peach'
export type Annotation = {
  id: string; bookId: string; place: ReadingPlace; kind: 'bookmark' | 'highlight' | 'note'
  createdAt: number; updatedAt?: number; label: string; quote?: string; from?: number; to?: number; color?: MarkColor
}
export const readerSurfaces = ['app', 'raised', 'paper', 'parchment', 'sage', 'linen', 'mist', 'slate', 'oled', 'custom'] as const
export type ReaderSurface = (typeof readerSurfaces)[number]
export type ChineseVariantMode = 'none' | 'zh-Hans' | 'zh-Hant'
export type ReaderPreference = {
  surface: ReaderSurface; customSurface: string; font: 'serif' | 'sans' | 'mono'; customFontId: string
  size: number; lineHeight: number; paragraphSpacing: number; textIndent: boolean; textAlign: 'left' | 'justify'
  chineseVariant: ChineseVariantMode
  brightness: number; margin: number
  flow: 'scroll' | 'page'; motion: 'smooth' | 'off'; tapTurn: boolean; tapZone: 'classic' | 'onehand'
  volumeTurn: boolean; showFooter: boolean
  immersed: boolean; keepAwake: boolean; pdfMode: 'auto' | 'original'; pdfFlow: 'continuous' | 'single'
}

export const defaultReadingPlace: ReadingPlace = { section: 0, fraction: 0 }
export const defaultPreference: ReaderPreference = {
  surface: 'app', customSurface: '#f4ecd8', font: 'serif', customFontId: '',
  size: 18, lineHeight: 1.75, paragraphSpacing: 0.9, textIndent: false, textAlign: 'left',
  chineseVariant: 'none',
  brightness: 100,
  flow: 'scroll', motion: 'smooth', margin: 22, tapTurn: false, tapZone: 'classic',
  volumeTurn: true, showFooter: true,
  immersed: false, keepAwake: false, pdfMode: 'auto', pdfFlow: 'continuous',
}

export function normalizeHexColor(value: unknown, fallback = defaultPreference.customSurface): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed
    return ('#' + r + r + g + g + b + b).toLowerCase()
  }
  return fallback
}

export function isDarkHexColor(hex: string): boolean {
  const clean = normalizeHexColor(hex)
  const r = parseInt(clean.slice(1, 3), 16)
  const g = parseInt(clean.slice(3, 5), 16)
  const b = parseInt(clean.slice(5, 7), 16)
  return (r * 299 + g * 587 + b * 114) / 1000 < 138
}

const fileLimits: Record<BookFormat, number> = { epub: 128, pdf: 256, txt: 24, md: 16 }
export function importFileLimit(format: BookFormat): number { return fileLimits[format] * 1024 * 1024 }

export function classifyBook(name: string): BookFormat | undefined {
  const ext = /\.([a-z]+)$/i.exec(name.trim())?.[1]?.toLowerCase()
  if (ext === 'markdown') return 'md'
  return bookFormats.find(format => format === ext)
}
export const inferTitle = (name: string) => name.trim().replace(/\.(?:epub|pdf|txt|md|markdown)$/i, '').trim() || '未命名文档'

export function decodeBookText(bytes: Uint8Array): string {
  for (const [a,b,charset] of [[0xff,0xfe,'utf-16le'],[0xfe,0xff,'utf-16be']] as const) {
    if (bytes[0] === a && bytes[1] === b) return new TextDecoder(charset, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n')
  }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(new TextDecoder('iso-8859-1').decode(bytes.subarray(0,4096)))) {
    throw new Error('此文件不是可阅读的纯文本。')
  }
  for (const charset of ['utf-8', 'gb18030']) {
    try { return new TextDecoder(charset, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n') } catch { /* try an alternate encoding */ }
  }
  throw new Error('无法识别纯文本编码，请另存为 UTF-8。')
}

export function resolveArchivePointer(base: string, href: string): {path: string; fragment?: string} | undefined {
  try {
    const [raw, rawFragment] = href.trim().split(/#(.*)/s, 2)
    const file = decodeURIComponent(raw.replace(/\?.*$/s, ''))
    if (/^(?:\/|[a-z][\w+.-]*:)|[\u0000-\u001f\\]/i.test(file)) return undefined
    const parts = file ? base.split('/').slice(0,-1) : base.split('/')
    for (const part of file.split('/')) {
      if (!part || part === '.') continue
      if (part === '..') { if (!parts.length) return undefined; parts.pop(); continue }
      parts.push(part)
    }
    if (!parts.length) return undefined
    return {path: parts.join('/'), ...(rawFragment ? {fragment:decodeURIComponent(rawFragment)} : {})}
  } catch { return undefined }
}

export type TextChapter = { title: string; raw: string }
const chapterPattern = /^(?:第[〇零一二三四五六七八九十百千万两\d]+[章回卷节部篇幕]|卷[〇零一二三四五六七八九十\d]+|Chapter\s+[\wIVXLC]+|Part\s+[\wIVXLC]+)(?:\s|[：:、.\u4e00-\u9fa5]|$)/i
const chapterLength = 32_000
export function splitTextBook(text: string, format: 'txt' | 'md'): TextChapter[] {
  const result: TextChapter[] = []
  let rows: string[] = [], length = 0, title = '', fence = ''
  const flush = () => {
    const raw = rows.join('\n').trim()
    if (raw) result.push({ title: title || (result.length ? '第 ' + (result.length + 1) + ' 节' : '正文'), raw })
    rows = []; length = 0; title = ''
  }
  for (const line of text.split('\n')) {
    if (format === 'md') {
      const tick = /^\s{0,3}(\x60{3,}|~{3,})/.exec(line)?.[1]
      if (tick) {
        if (!fence) fence = tick
        else if (tick[0] === fence[0] && tick.length >= fence.length) fence = ''
        rows.push(line); length += line.length + 1; continue
      }
    }
    const label = fence ? '' : format === 'md'
      ? /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]?.trim()
      : line.trim().length <= 88 && chapterPattern.test(line.trim()) ? line.trim() : ''
    if (label) { flush(); title = label }
    else if (!fence && length >= chapterLength && (!line.trim() || length >= chapterLength * 2)) flush()
    if (line.length > chapterLength * 2 && format === 'txt') {
      for (let i = 0; i < line.length; i += chapterLength) {
        rows.push(line.slice(i,i+chapterLength))
        if (i + chapterLength < line.length) flush()
      }
    } else { rows.push(line); length += line.length + 1 }
  }
  flush()
  return result.length ? result : [{title:'正文',raw:''}]
}

function adjust(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max,Math.max(min,value)) : fallback
}
function pick<T extends string>(items: readonly T[], value: unknown, fallback: T): T {
  return items.find(item => item === value) ?? fallback
}
export function makePreference(value: unknown): ReaderPreference {
  const r = value && typeof value === 'object' ? value as Record<string,unknown> : {}
  return {
    // Unknown/legacy standalone reader palettes fall back to the App surface.
    surface: pick(readerSurfaces, r.surface, defaultPreference.surface),
    customSurface: normalizeHexColor(r.customSurface, defaultPreference.customSurface),
    font: pick(['serif','sans','mono'], r.font, defaultPreference.font),
    customFontId: typeof r.customFontId === 'string' ? r.customFontId.slice(0, 80) : '',
    size: adjust(r.size,13,34,defaultPreference.size),
    lineHeight: adjust(r.lineHeight,1.25,2.45,defaultPreference.lineHeight),
    paragraphSpacing: adjust(r.paragraphSpacing,0.35,1.8,defaultPreference.paragraphSpacing),
    textIndent: r.textIndent===true,
    textAlign: pick(['left','justify'], r.textAlign, defaultPreference.textAlign),
    chineseVariant: pick(['none','zh-Hans','zh-Hant'], r.chineseVariant, defaultPreference.chineseVariant),
    brightness: adjust(r.brightness,32,100,defaultPreference.brightness),
    margin: adjust(r.margin,12,58,defaultPreference.margin),
    flow: pick(['scroll','page'],r.flow,defaultPreference.flow),
    motion: pick(['smooth','off'],r.motion,defaultPreference.motion),
    tapTurn: typeof r.tapTurn === 'boolean' ? r.tapTurn : defaultPreference.tapTurn,
    tapZone: pick(['classic','onehand'], r.tapZone, defaultPreference.tapZone),
    volumeTurn: typeof r.volumeTurn === 'boolean' ? r.volumeTurn : defaultPreference.volumeTurn,
    showFooter: typeof r.showFooter === 'boolean' ? r.showFooter : defaultPreference.showFooter,
    immersed: r.immersed===true,
    keepAwake: r.keepAwake===true,
    pdfMode: pick(['auto','original'],r.pdfMode,defaultPreference.pdfMode),
    pdfFlow: pick(['continuous','single'],r.pdfFlow,defaultPreference.pdfFlow),
  }
}
export function clampPlace(place: ReadingPlace, sectionCount: number): ReadingPlace {
  const section = Math.floor(adjust(place.section,0,Math.max(sectionCount - 1,0),0))
  return {section,fraction:adjust(place.fraction,0,1,0),...(typeof place.textOffset === 'number' && Number.isSafeInteger(place.textOffset) && place.textOffset >= 0 ? {textOffset:place.textOffset} : {})}
}
export function bookPositionLabel(format:BookFormat,index:number):string {
  return '第 '+(index+1)+(format==='pdf'?' 页':' 节')
}

export function formatProgress(place: ReadingPlace, count: number): number {
  if (!count) return 0
  const pos=clampPlace(place,count)
  const result=100*(pos.section+pos.fraction)/count
  return result >= 100 ? 100 : Math.min(99, Math.floor(result))
}
export function textMatches(text: string, term: string, limit = 20): {start: number; end: number; snippet: string}[] {
  const clean = term.trim().slice(0,120).replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')
  if (!clean) return []
  const matcher = new RegExp(clean,'giu'), results: ReturnType<typeof textMatches> = []
  while (results.length < limit) {
    const found = matcher.exec(text)
    if (!found) break
    const start = found.index, end = matcher.lastIndex
    results.push({start,end,snippet:(start>36?'…':'')+text.slice(Math.max(0,start-36),end+50).replace(/\s+/g,' ')+(end+50<text.length?'…':'')})
  }
  return results
}
