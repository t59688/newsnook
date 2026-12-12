/** 作者头像、蓝 V、表情等常见小图路径 */
const BADGE_URL_RE =
  /(?:\/(?:avatar|face|icon|emoji|emotion|sticker|badge|vip|verified|v-icon|userhead|headimg)(?:\/|[._-]|$)|(?:vip_?badge|verified_?badge|auth_?icon))/i
const BADGE_SIZE_MAX = 72
const LOADED_BADGE_MAX = 96
const LOADED_DECORATIVE_MAX = 8
/** 高清头像/台标常被源站用 CSS 缩成小图；正方形且不太大时按徽章处理 */
const LOADED_SQUARE_BADGE_MAX = 240

export type ReaderImageRole = 'content' | 'badge' | 'decorative'

function parsePxSize(raw: string | null | undefined): number | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || /%|auto|vw|vh|em|rem/i.test(trimmed)) return null
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*px$/i) ?? trimmed.match(/^(\d+(?:\.\d+)?)$/)
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) ? value : null
}

function readStylePx(style: string, prop: 'width' | 'height'): number | null {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i')
  const match = style.match(re)
  return match ? parsePxSize(match[1]) : null
}

/**
 * 根据源站 HTML 上的尺寸线索 / URL 判断是否为徽章类小图。
 * 消毒会剥掉 style/class，所以必须在 normalize 阶段打上 data-reader-role。
 */
export function inferImageDisplayRole(img: Pick<Element, 'getAttribute'>): ReaderImageRole {
  const widthAttr = parsePxSize(img.getAttribute('width'))
  const heightAttr = parsePxSize(img.getAttribute('height'))
  const style = img.getAttribute('style') || ''
  const widthStyle = readStylePx(style, 'width')
  const heightStyle = readStylePx(style, 'height')
  const dataW = parsePxSize(img.getAttribute('data-w') || img.getAttribute('data-width'))
  const dataH = parsePxSize(img.getAttribute('data-h') || img.getAttribute('data-height'))

  const sizes = [widthAttr, heightAttr, widthStyle, heightStyle, dataW, dataH].filter(
    (value): value is number => value != null,
  )
  if (sizes.some((value) => value > 0 && value <= BADGE_SIZE_MAX)) {
    // 任一边明确是小尺寸 → 徽章；避免把「宽 40、高 400」的异常图当正文通栏
    if (sizes.every((value) => value <= BADGE_SIZE_MAX * 2)) return 'badge'
  }

  const src =
    img.getAttribute('src') ||
    img.getAttribute('data-src') ||
    img.getAttribute('data-original') ||
    img.getAttribute('data-actualsrc') ||
    ''
  if (BADGE_URL_RE.test(src)) return 'badge'

  const alt = (img.getAttribute('alt') || '').trim()
  if (/^(?:认证|会员|vip|verified|v)$/i.test(alt)) return 'badge'

  return 'content'
}

/** 图片加载后按自然尺寸兜底分类（源站未声明尺寸时） */
export function classifyLoadedImage(naturalWidth: number, naturalHeight: number): ReaderImageRole {
  const max = Math.max(naturalWidth, naturalHeight)
  const min = Math.min(naturalWidth, naturalHeight)
  if (max <= LOADED_DECORATIVE_MAX) return 'decorative'
  if (max <= LOADED_BADGE_MAX) return 'badge'
  // 接近正方形的中等图（台标、头像、认证标）常被源站 CSS 缩到一行高
  if (max <= LOADED_SQUARE_BADGE_MAX && min > 0 && max / min <= 1.25) return 'badge'
  return 'content'
}

