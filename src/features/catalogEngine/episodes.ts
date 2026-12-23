import { catalogBaseUrl, catalogDocument } from './extractors/domCards'
import { absoluteUrl, isUtilityPath, stripTags } from './normalize'

export interface CatalogEpisode {
  title: string
  url: string
}

export interface CatalogEpisodeGroup {
  name: string
  episodes: CatalogEpisode[]
}

const MAX_GROUPS = 8
const MAX_EPISODES_PER_GROUP = 200
const PLAY_ROUTE_RE = /\/(?:vodplay|vod-play|vod\/play|video\/play|play|player|eps|ep|watch)(?:\/|[-_?]|$)/i
const PLAYLIST_CONTAINER_SEL =
  '.stui-content__playlist, .myui-content__list, .module-play-list, .module-play-list-content, .playlist, .play-list, .episode-list, .anthology-list-play, .sort-list, [data-playlist]'
const JUNK_EPISODE_RE = /^(?:立即播放|播放|在线播放|马上观看|收藏|分享|下载|报错|刷新|求片|反馈|上一集|下一集|排序|正序|倒序|展开|收起|全部|更多|线路|切换线路)$/i

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function cleanEpisodeTitle(raw: string): string {
  return stripTags(raw).replace(/\s+/g, ' ').trim().slice(0, 48)
}

function inferGroupName(container: Element, index: number): string {
  const fromAttr = container.getAttribute('data-name') || container.getAttribute('data-title')
  if (fromAttr?.trim()) return fromAttr.trim().slice(0, 28)

  const prev = container.previousElementSibling
  if (prev && /^h[2-5]$|^(?:div|p|header)$/i.test(prev.tagName)) {
    const heading = prev.querySelector('h2, h3, h4, h5, .title, strong') ?? prev
    const text = stripTags(heading.textContent || '').replace(/\s+/g, ' ').trim()
    if (text && text.length >= 2 && text.length <= 20 && !/^(?:选集|播放|线路列表)$|播放器|排序|正序|倒序/.test(text)) {
      return text
    }
  }
  return index === 0 ? '选集' : `线路 ${index + 1}`
}

function isPlayCandidate(absUrl: string, pageUrl: string): boolean {
  if (absUrl === pageUrl || isUtilityPath(absUrl)) return false
  try {
    const parsed = new URL(absUrl)
    const origin = new URL(pageUrl).origin
    if (parsed.origin !== origin) return false
    if (PLAY_ROUTE_RE.test(parsed.pathname)) return true
    if (parsed.searchParams.has('play') || parsed.searchParams.has('ep')) return true
    return false
  } catch {
    return false
  }
}

function collectEpisodesFrom(
  anchors: Element[],
  baseUrl: string,
  pageUrl: string,
  seenGlobal: Set<string>,
): CatalogEpisode[] {
  const result: CatalogEpisode[] = []
  const seenLocal = new Set<string>()
  for (const anchor of anchors) {
    const rawHref = anchor.getAttribute('href') || ''
    if (!rawHref || /^(?:javascript:|#|mailto:|tel:)/i.test(rawHref.trim())) continue
    const absUrl = absoluteUrl(rawHref, baseUrl)
    if (!absUrl || seenLocal.has(absUrl) || !isPlayCandidate(absUrl, pageUrl)) continue
    const title = cleanEpisodeTitle(
      anchor.textContent || anchor.getAttribute('title') || anchor.getAttribute('aria-label') || '',
    )
    if (!title || JUNK_EPISODE_RE.test(title)) continue
    seenLocal.add(absUrl)
    seenGlobal.add(absUrl)
    result.push({ title, url: absUrl })
    if (result.length >= MAX_EPISODES_PER_GROUP) break
  }
  return result
}

/**
 * Extracts episode / playlist groups generically from CMS detail page HTML.
 * Supports common MacCMS/Feifei/Zanpian/generic playlist containers and play routes.
 */
export function extractDetailEpisodes(html: string, pageUrl: string): CatalogEpisodeGroup[] {
  const document = catalogDocument(html)
  const baseUrl = catalogBaseUrl(document, pageUrl)
  const groups: CatalogEpisodeGroup[] = []
  const seenGlobal = new Set<string>()

  const containers = [...document.querySelectorAll(PLAYLIST_CONTAINER_SEL)].filter((el) => {
    if (el.closest('nav, header, footer, .related, .related-posts')) return false
    return true
  })

  for (const container of containers) {
    const anchors = [...container.querySelectorAll('a[href]')]
    const episodes = collectEpisodesFrom(anchors, baseUrl, pageUrl, seenGlobal)
    if (!episodes.length) continue
    // Avoid duplicating a group whose URLs are entirely contained in an earlier group.
    if (groups.some((g) => g.episodes.length === episodes.length && g.episodes[0]?.url === episodes[0]?.url)) {
      continue
    }
    groups.push({ name: inferGroupName(container, groups.length), episodes })
    if (groups.length >= MAX_GROUPS) break
  }

  // Fallback: group bare play-route links by their nearest shared list/section parent.
  if (!groups.length) {
    const buckets = new Map<Element, Element[]>()
    for (const anchor of document.querySelectorAll('a[href]')) {
      if (anchor.closest('nav, header, footer, .related, .related-posts, .sidebar, aside')) continue
      const rawHref = anchor.getAttribute('href') || ''
      const absUrl = rawHref && absoluteUrl(rawHref, baseUrl)
      if (!absUrl || !isPlayCandidate(absUrl, pageUrl)) continue
      const parent = anchor.closest('ul, ol, div, section') ?? document.body
      if (!parent) continue
      const list = buckets.get(parent)
      if (list) list.push(anchor)
      else buckets.set(parent, [anchor])
    }

    const sorted = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length)
    for (const [container, anchors] of sorted) {
      const episodes = collectEpisodesFrom(anchors, baseUrl, pageUrl, seenGlobal)
      if (!episodes.length) continue
      if (groups.some((g) => g.episodes[0]?.url === episodes[0]?.url)) continue
      groups.push({ name: inferGroupName(container, groups.length), episodes })
      if (groups.length >= MAX_GROUPS) break
    }
  }

  return groups
}

/**
 * Emits sanitized semantic HTML for episode selection inside ReaderScreen.
 */
export function catalogEpisodesHtml(groups: CatalogEpisodeGroup[]): string {
  if (!groups.length) return ''
  const total = groups.reduce((sum, g) => sum + g.episodes.length, 0)
  if (!total) return ''

  const body = groups
    .map((group) => {
      const showLabel = groups.length > 1 || (group.name && group.name !== '选集')
      const head = showLabel
        ? `<div data-reader-role="catalog-episode-group-head">${escapeHtml(group.name)}<span>${group.episodes.length} 集</span></div>`
        : ''
      const pills = group.episodes
        .map(
          (ep) =>
            `<a href="${escapeHtml(ep.url)}" data-reader-role="catalog-episode" data-episode-title="${escapeHtml(ep.title)}">${escapeHtml(ep.title)}</a>`,
        )
        .join('')
      return `<div data-reader-role="catalog-episode-group">${head}<div data-reader-role="catalog-episode-grid">${pills}</div></div>`
    })
    .join('')

  return `<section data-reader-role="catalog-episodes"><h2>选集播放${total > 1 ? ` · 共 ${total} 集` : ''}</h2>${body}</section>`
}
