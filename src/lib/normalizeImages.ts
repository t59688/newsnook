import { parseHTML } from 'linkedom'

const PLACEHOLDER_RE = /(?:\/images\/v2\/t\.png|spacer\.gif|lazy\.png|placeholder|1x1)\b/i
import { inferImageDisplayRole } from './imageRole'
export { inferImageDisplayRole, classifyLoadedImage, type ReaderImageRole } from './imageRole'

function pickImageUrl(img: Element, baseUrl: string): string | null {
  const attrs = [
    'data-original',
    'data-src',
    'data-lazy-src',
    'data-actualsrc',
    'data-url',
    'data-preview',
    'src',
  ]

  for (const name of attrs) {
    const raw = img.getAttribute(name)
    if (!raw) continue
    const resolved = resolveUrl(raw, baseUrl)
    if (!resolved) continue
    if (resolved.startsWith('data:image/')) return resolved
    if (PLACEHOLDER_RE.test(resolved)) continue
    return resolved
  }

  const advance = img.getAttribute('data-advance')
  if (advance) {
    try {
      const decoded = atob(advance)
      const parsed = JSON.parse(decoded) as Array<{ Url?: string; url?: string }>
      const first = parsed.find((item) => item.Url || item.url)
      const candidate = first?.Url || first?.url
      const resolved = candidate ? resolveUrl(candidate, baseUrl) : null
      if (resolved && !PLACEHOLDER_RE.test(resolved)) return resolved
    } catch {
      // ignore malformed advance payload
    }
  }

  return null
}

function resolveUrl(raw: string, baseUrl: string): string | null {
  const value = raw.trim()
  if (!value || value === '#' || value.startsWith('javascript:')) return null
  try {
    if (value.startsWith('//')) return `https:${value}`
    return new URL(value, baseUrl).toString()
  } catch {
    return null
  }
}

function absolutizeSrcset(srcset: string, baseUrl: string): string {
  return srcset
    .split(',')
    .map((part) => {
      const trimmed = part.trim()
      if (!trimmed) return ''
      const pieces = trimmed.split(/\s+/)
      const url = resolveUrl(pieces[0], baseUrl)
      if (!url || PLACEHOLDER_RE.test(url)) return ''
      return [url, ...pieces.slice(1)].join(' ')
    })
    .filter(Boolean)
    .join(', ')
}

/**
 * 在消毒前规范化正文图片：
 * - 提升 lazyload 真实地址（data-original / data-src / data-advance）
 * - 补全相对路径与协议相对路径
 * - Web 开发态可走 /api/image 代理，规避 CDN 防盗链
 * - Web 反代时可选 transformUrl 改写为包装地址
 */
export function normalizeContentImages(
  html: string,
  baseUrl: string,
  options?: {
    proxyImages?: boolean
    /** 优先于 /api/image；返回 falsy 则回退默认逻辑 */
    transformUrl?: (url: string) => string | null | undefined
  },
): string {
  const wrapped = `<div id="newsnook-root">${html}</div>`
  const { document } = parseHTML(wrapped)
  const root = document.getElementById('newsnook-root')
  if (!root) return html

  for (const img of Array.from(root.querySelectorAll('img'))) {
    const url = pickImageUrl(img, baseUrl)
    if (!url) {
      img.remove()
      continue
    }

    const transformed = options?.transformUrl?.(url)
    const finalUrl =
      transformed && transformed.length > 0
        ? transformed
        : options?.proxyImages && url.startsWith('http')
          ? `/api/image?url=${encodeURIComponent(url)}`
          : url

    const role = inferImageDisplayRole(img)

    img.setAttribute('src', finalUrl)
    img.setAttribute('loading', 'lazy')
    img.setAttribute('decoding', 'async')
    // 微信公众号 CDN（mmbiz.qpic.cn）按 Referer 防盗链：带 localhost/他站会返回「未经允许不可引用」占位图；去掉即可
    img.setAttribute('referrerpolicy', 'no-referrer')
    if (role === 'badge') img.setAttribute('data-reader-role', 'badge')
    else img.removeAttribute('data-reader-role')

    const srcset = img.getAttribute('srcset')
    if (srcset) {
      const absolute = absolutizeSrcset(srcset, baseUrl)
      if (absolute) img.setAttribute('srcset', absolute)
      else img.removeAttribute('srcset')
    }

    for (const name of [
      'data-original',
      'data-src',
      'data-lazy-src',
      'data-actualsrc',
      'data-advance',
      'data-preview',
      'data-url',
    ]) {
      img.removeAttribute(name)
    }
  }

  // 同步处理正文里的普通链接相对路径
  for (const anchor of Array.from(root.querySelectorAll('a[href]'))) {
    const href = anchor.getAttribute('href')
    const resolved = href ? resolveUrl(href, baseUrl) : null
    if (resolved) anchor.setAttribute('href', resolved)
  }

  return root.innerHTML
}
