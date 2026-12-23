/**
 * Local-first CMS cinema watch history & search history.
 * Never touches NewsNook Cloud; safe fallback when storage is unavailable.
 */

const WATCH_KEY = 'newsnook:cms-watch-history:v1'
const SEARCH_KEY = 'newsnook:cms-search-history:v1'
export const CMS_WATCH_UPDATED_EVENT = 'newsnook:cms-watch-updated'
const MAX_WATCH_ITEMS = 40
const MAX_SEARCH_PER_SITE = 8

function notifyWatchUpdated(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(CMS_WATCH_UPDATED_EVENT))
    }
  } catch {
    // ignore non-browser test environments
  }
}

export interface CmsWatchEntry {
  sourceId: string
  originUrl: string
  title: string
  image?: string
  episodeTitle?: string
  episodeUrl?: string
  watchedUrls?: string[]
  updatedAt: number
}

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage quota/privacy failures
  }
}

export function listCmsWatchHistory(sourceId?: string, limit = 10): CmsWatchEntry[] {
  const all = readJson<CmsWatchEntry[]>(WATCH_KEY, [])
  if (!Array.isArray(all)) return []
  const filtered = sourceId ? all.filter((item) => item.sourceId === sourceId) : all
  return filtered
    .filter((item) => Boolean(item?.originUrl && item?.title))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit)
}

export function getCmsWatchEntry(originUrl: string): CmsWatchEntry | undefined {
  if (!originUrl) return undefined
  const all = readJson<CmsWatchEntry[]>(WATCH_KEY, [])
  if (!Array.isArray(all)) return undefined
  return all.find(
    (item) =>
      item.originUrl === originUrl ||
      item.episodeUrl === originUrl ||
      (Array.isArray(item.watchedUrls) && item.watchedUrls.includes(originUrl)),
  )
}

export function recordCmsWatch(input: {
  sourceId: string
  originUrl: string
  title: string
  image?: string
  episodeTitle?: string
  episodeUrl?: string
}): CmsWatchEntry[] {
  if (!input.sourceId || !input.originUrl || !input.title) return listCmsWatchHistory(input.sourceId)
  const all = readJson<CmsWatchEntry[]>(WATCH_KEY, [])
  const safeAll = Array.isArray(all) ? all : []
  const existing = safeAll.find(
    (item) =>
      item.sourceId === input.sourceId &&
      (item.originUrl === input.originUrl ||
        (input.episodeUrl && item.episodeUrl === input.episodeUrl)),
  )
  const watchedSet = new Set<string>(existing?.watchedUrls ?? [])
  if (input.episodeUrl) watchedSet.add(input.episodeUrl)
  watchedSet.add(input.originUrl)

  const entry: CmsWatchEntry = {
    sourceId: input.sourceId,
    originUrl: existing?.originUrl || input.originUrl,
    title: input.title,
    image: input.image || existing?.image,
    episodeTitle: input.episodeTitle || existing?.episodeTitle,
    episodeUrl: input.episodeUrl || existing?.episodeUrl,
    watchedUrls: [...watchedSet].slice(-60),
    updatedAt: Date.now(),
  }

  const next = [
    entry,
    ...safeAll.filter((item) => !(item.sourceId === entry.sourceId && item.originUrl === entry.originUrl)),
  ].slice(0, MAX_WATCH_ITEMS)
  writeJson(WATCH_KEY, next)
  notifyWatchUpdated()
  return next.filter((item) => item.sourceId === input.sourceId)
}

export function clearCmsWatchHistory(sourceId: string): void {
  const all = readJson<CmsWatchEntry[]>(WATCH_KEY, [])
  if (!Array.isArray(all)) return
  writeJson(
    WATCH_KEY,
    all.filter((item) => item.sourceId !== sourceId),
  )
  notifyWatchUpdated()
}

export function listCmsSearchHistory(sourceId: string): string[] {
  if (!sourceId) return []
  const map = readJson<Record<string, string[]>>(SEARCH_KEY, {})
  const list = map?.[sourceId]
  return Array.isArray(list) ? list.filter((q) => typeof q === 'string' && q.trim()).slice(0, MAX_SEARCH_PER_SITE) : []
}

export function recordCmsSearchQuery(sourceId: string, query: string): string[] {
  const trimmed = query.trim()
  if (!sourceId || !trimmed) return listCmsSearchHistory(sourceId)
  const map = readJson<Record<string, string[]>>(SEARCH_KEY, {})
  const current = Array.isArray(map?.[sourceId]) ? map[sourceId] : []
  const next = [trimmed, ...current.filter((item) => item !== trimmed)].slice(0, MAX_SEARCH_PER_SITE)
  writeJson(SEARCH_KEY, { ...(map && typeof map === 'object' ? map : {}), [sourceId]: next })
  return next
}

export function clearCmsSearchHistory(sourceId: string): void {
  if (!sourceId) return
  const map = readJson<Record<string, string[]>>(SEARCH_KEY, {})
  if (!map || typeof map !== 'object') return
  delete map[sourceId]
  writeJson(SEARCH_KEY, map)
}
