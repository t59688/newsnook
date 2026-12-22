import { CMS_STARTER_PRESETS, type CmsStarterTopic } from '../../sources/registry/cmsStarters'
import type { NewsSource } from '../../sources/registry/model'

export const CMS_STARTER_SELECTION_KEY = 'newsnook:cms-starter-sites:v1'
const knownIds = new Set(CMS_STARTER_PRESETS.map(item => item.source.id))
type LocalStorageAccess = Pick<Storage, 'getItem' | 'setItem'>

export interface CmsStarterOption {
  id: string
  name: string
  domain: string
  topic: CmsStarterTopic
  description: string
  category: string
  state: 'on' | 'off' | 'custom'
}

function knownSelection(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids = new Set(value)
  return CMS_STARTER_PRESETS.flatMap(({ source }) => ids.has(source.id) ? [source.id] : [])
}

export function readCmsStarterIds(storage?: LocalStorageAccess): string[] {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(CMS_STARTER_SELECTION_KEY)
    return raw ? knownSelection(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

/** Only the curated IDs are saved; no remote fetch or change to user subscriptions is involved. */
export function updateCmsStarterIds(
  storage: LocalStorageAccess | undefined, ids: string[], id: string, enabled: boolean,
): string[] | null {
  if (!knownIds.has(id)) return null
  if (ids.includes(id) === enabled) return ids
  const next = enabled ? knownSelection([...ids, id]) : ids.filter(item => item !== id)
  try {
    const target = storage ?? globalThis.localStorage
    if (!target) return null
    target.setItem(CMS_STARTER_SELECTION_KEY, JSON.stringify(next))
    return next
  } catch {
    return null
  }
}

function catalogKey(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.host.replace(/^www\./i, '') + url.pathname.replace(/\/+$/, '') + url.search
  } catch {
    return null
  }
}

export function buildCmsShelf(customSources: readonly NewsSource[], optedIn: readonly string[]) {
  const sources = customSources.filter(source => source.kind === 'web-catalog')
  const enabled = new Set(optedIn)
  const customUrls = new Set(sources.map(source => catalogKey(source.url)))
  const starters = CMS_STARTER_PRESETS.map(({ source, description, topic, category }): CmsStarterOption => {
    const duplicate = customUrls.has(catalogKey(source.url))
    const active = enabled.has(source.id) && !duplicate
    if (active) sources.push(source)
    return {
      id: source.id, name: source.name, domain: new URL(source.url).hostname.replace(/^www\./, ''),
      topic, description, category, state: duplicate ? 'custom' : active ? 'on' : 'off',
    }
  })
  return { sources, starters }
}
