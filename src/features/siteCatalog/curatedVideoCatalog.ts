import { CMS_STARTERS, type CmsVideoCatalog } from '../../sources/registry/cmsStarters'
import type { CatalogItem } from '../catalogEngine/types'
import type { CatalogLink } from './types'
import { siteUrl } from './siteUrl'

const MEDIA_PATHS: Record<CmsVideoCatalog, RegExp> = {
  plex: /^\/(?:[a-z]{2}(?:-[a-z0-9]{2,8})?\/)?(?:movie|show)\/[a-z0-9][a-z0-9-]{0,159}\/?$/i,
  mosfilm: /^\/cinema\/films\/[a-z0-9][a-z0-9-]{0,159}\/?$/i,
}
const PAGE_PATHS: Record<CmsVideoCatalog, RegExp> = {
  plex: /^\/(?:[a-z]{2}(?:-[a-z0-9]{2,8})?\/)?on-demand(?:\/(?:category|list)\/[a-z0-9-]+)?\/?$/i,
  mosfilm: /^\/cinema\/films\/?$/i,
}
const CARD_LIMIT = 200

function canonicalTitleUrl(provider: CmsVideoCatalog, sourceUrl: string, candidate: string): string | undefined {
  const url = siteUrl(candidate, sourceUrl)
  if (!url) return undefined
  const item = new URL(url)
  if (!MEDIA_PATHS[provider].test(item.pathname)) return undefined
  item.search = ''
  return item.href
}

export function cmsOfficialPlaybackUrl(sourceId: string, articleUrl: string): string | undefined {
  const preset = CMS_STARTERS.find(item => item.source.id === sourceId)
  return preset ? canonicalTitleUrl(preset.provider, preset.source.url, articleUrl) : undefined
}

function clean(value: string | null | undefined): string | undefined {
  const text = value?.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 240) : undefined
}

function imageUrl(image: Element | null, base: URL): string | undefined {
  const srcSet = image?.getAttribute('srcset') || image?.getAttribute('srcSet')
  const src = image?.getAttribute('data-src') || image?.getAttribute('src')
  const raw = src && !src.startsWith('data:') ? src : srcSet?.split(',')[0]?.trim().split(/\s+/)[0]
  if (!raw) return undefined
  try {
    const url = new URL(raw, base)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch { return undefined }
}

export function curatedCinemaItems(provider: CmsVideoCatalog, document: Document, pageUrl: string, sourceUrl: string): CatalogItem[] {
  const url = new URL(pageUrl)
  if (url.origin !== new URL(sourceUrl).origin || !PAGE_PATHS[provider].test(url.pathname)) return []
  // The Online filter is needed to separate the Mosfilm streaming catalog from its full collection.
  if (provider === 'mosfilm' && url.searchParams.get('tags') !== 'online') return []
  const selector = provider === 'plex'
    ? 'a[href*="/movie/"], a[href*="/show/"]'
    : '.catalog-list__wrapper a.catalog-list__card[href]'
  const items = new Map<string, CatalogItem>()
  const hero = new Set<string>()
  for (const anchor of Array.from(document.querySelectorAll(selector)).slice(0, CARD_LIMIT * 2)) {
    if (anchor.closest('header, nav, footer, [role="navigation"]')) continue
    const href = anchor.getAttribute('href') || ''
    const link = canonicalTitleUrl(provider, sourceUrl, href)
    if (!link) continue
    const promotional = provider === 'plex' && new URL(href, url).searchParams.has('context.unit')
    const image = anchor.querySelector('img') ?? (provider === 'plex' ? anchor.closest('figure')?.querySelector('img') ?? null : null)
    const existing = items.get(link)
    if (existing) {
      if (!existing.image || (hero.has(link) && !promotional)) {
        const poster = imageUrl(image, url)
        if (poster) {
          existing.image = poster
          if (!promotional) hero.delete(link)
        }
      }
      continue
    }
    const title = provider === 'plex'
      ? clean(anchor.getAttribute('aria-label') || anchor.getAttribute('title') || image?.getAttribute('alt') || anchor.textContent)
      : clean(anchor.querySelector('.card-shiny__title')?.textContent)
    if (!title) continue
    if (promotional) hero.add(link)
    items.set(link, {
      id: link, title, originUrl: link, image: imageUrl(image, url),
      summary: provider === 'mosfilm' ? clean(anchor.querySelector('.card-shiny__bottom')?.textContent) : undefined,
      contentType: 'video', entityType: 'video',
    })
    if (items.size >= CARD_LIMIT) break
  }
  return [...items.values()]
}

export function curatedCinemaNextUrl(provider: CmsVideoCatalog, pageUrl: string, candidate?: string) {
  if (!candidate) return undefined
  const next = siteUrl(candidate, pageUrl)
  if (!next) return undefined
  const url = new URL(next)
  if (!PAGE_PATHS[provider].test(url.pathname)) return undefined
  if (provider === 'mosfilm' && url.searchParams.get('tags') !== 'online') return undefined
  return next
}

/** Plex publishes its genres as normal links even when its sidebar menu starts closed. */
export function curatedCinemaCategories(provider: CmsVideoCatalog, document: Document, pageUrl: string): CatalogLink[] {
  if (provider !== 'plex') return []
  const result = new Map<string, CatalogLink>()
  for (const anchor of Array.from(document.querySelectorAll('a[href*="/on-demand/category/"]')).slice(0, 80)) {
    const href = anchor.getAttribute('href')
    const title = clean(anchor.textContent)
    const url = href ? curatedCinemaNextUrl(provider, pageUrl, href) : undefined
    if (title && url) result.set(url, { title, url })
  }
  return [...result.values()].slice(0, 18)
}

/** Mosfilm's public list uses PAGEN_1; its visible "more" control is our stopping signal. */
export function curatedCinemaMore(provider: CmsVideoCatalog, document: Document, pageUrl: string) {
  if (provider !== 'mosfilm') return undefined
  if (!document.querySelector('.catalog-list__card')
    || !document.querySelector('button.filters-wrapper-2__btn-more:not([disabled]):not([hidden]):not([aria-disabled="true"])')) return undefined
  const url = new URL(pageUrl)
  const current = url.searchParams.get('PAGEN_1') ?? '1'
  if (!/^[1-9]\d?$/.test(current) || Number(current) >= 24) return undefined
  url.searchParams.set('PAGEN_1', String(Number(current) + 1))
  return curatedCinemaNextUrl(provider, pageUrl, url.href)
}
