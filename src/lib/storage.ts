import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

import { SOURCE_GROUPS } from '../sources/registry/model'
import { log } from './logger'
import type { Article } from './types'

const PREFIX = 'newsnook:'
/** Preserve the existing wiki settings key while giving it native durability. */
export const WIKI_SETTINGS_STORAGE_KEY = 'newsnook.wiki.settings.v1'
/** 列表缓存超过这个时长就不再展示，避免弱网时看到过于陈旧的版面 */
const LIST_CACHE_MAX_AGE = 1000 * 60 * 60 * 24 * 7
const useNativePreferences = Capacitor.isNativePlatform()

export const LIST_CACHE_PREFIX = 'cache:v3:'
const LOCAL_CACHE_PREFIXES = [LIST_CACHE_PREFIX, 'body:']

/**
 * 云同步的本地状态。都要进冷启动镜像：Android 上如果 shadow/outbox 没被还原，
 * 重启后会把已经同步过的配置当成新改动重推一遍。
 * 这些结构里只有指纹与游标，不含 Session、也不含 Secret 明文。
 */
export const SYNC_STATE_KEY = 'sync-state:v1'
export const SYNC_JOURNAL_KEY = 'sync-journal:v1'
/** 与 sync-state 分开存，避免同步域重置时向云端登记成新设备 */
export const DEVICE_ID_KEY = 'device-id'
export const SYNC_ONBOARDING_KEY = 'sync-onboarding-seen'
export const SCHEME_ONBOARDING_KEY = 'scheme-onboarding-seen'
/** 首次同步基线选择前的本机快照，只落 localStorage（见 lib/backup.ts） */
export const SYNC_SAFETY_SNAPSHOT_KEY = 'sync-safety-snapshot:v1'

/**
 * 冷启动只镜像这些键。列表/正文缓存已是 localOnly，其余键延后清理即可。
 * 全量 Preferences.keys() + 逐 key get 会明显拖慢 Android 复启。
 */
const BOOTSTRAP_MIRROR_KEYS = [
  'preferences',
  'enabled',
  'presets',
  'splash-seen',
  'tour-seen',
  'later-items',
  'later',
  'read',
  'appUpdate',
  SYNC_STATE_KEY,
  SYNC_JOURNAL_KEY,
  DEVICE_ID_KEY,
  SYNC_ONBOARDING_KEY,
  SCHEME_ONBOARDING_KEY,
] as const

/** 阅读位置：条目多但每条很小，只落 localStorage，避免每次滚动都写原生 Preferences */
export const READING_POSITION_KEY = 'reading-pos'

// A failed hydrate must not confer authority on a missing or stale local mirror.
const unavailable = new Set<string>()
const collectionKeys = new Set(['read', 'later-items'])
const replacements = new Map<string, number>()
const pendingMirrors = new Map<string, Promise<void>>()

function reportNativeStorageError(operation: string, error: unknown): void {
  log.storage.warn(`Native Preferences ${operation} failed`, error)
}

async function cleanupLegacyNativeCacheKeys(): Promise<void> {
  try {
    const { keys } = await Preferences.keys()
    const legacyCacheKeys = keys.filter(
      (key) =>
        key.startsWith(PREFIX) &&
        LOCAL_CACHE_PREFIXES.some((cachePrefix) => key.startsWith(PREFIX + cachePrefix)),
    )
    if (!legacyCacheKeys.length) return
    await Promise.all(
      legacyCacheKeys.map((key) =>
        Preferences.remove({ key }).catch((error: unknown) => {
          reportNativeStorageError('remove legacy cache', error)
        }),
      ),
    )
  } catch (error) {
    reportNativeStorageError('cleanup legacy', error)
  }
}

/**
 * Preferences is the durable native store; localStorage remains a synchronous mirror
 * so the existing React state initialization path stays deterministic.
 */
export async function hydrateNativeStorage(): Promise<void> {
  if (!useNativePreferences) return

  try {
    await Promise.all(
      [...BOOTSTRAP_MIRROR_KEYS.map(key => PREFIX + key), WIKI_SETTINGS_STORAGE_KEY].map(async (storageKey) => {
        const current = storageKey === PREFIX + 'later-items' ? laterGeneration() : null
        try {
          const { value } = await Preferences.get({ key: storageKey })
          if (current && !current()) return
          if (value !== null) localStorage.setItem(storageKey, value)
          else if (current) backfillLegacyLater(storageKey)
          unavailable.delete(storageKey)
        } catch (error) {
          if (current && !current()) return
          if (collectionKeys.has(storageKey.slice(PREFIX.length))) unavailable.add(storageKey)
          reportNativeStorageError(`hydrate ${storageKey}`, error)
        }
      }),
    )

    // 历史误写入 Preferences 的大缓存清理由空闲时段完成，不挡首屏
    const schedule =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 4000 })
        : (cb: () => void) => window.setTimeout(cb, 1500)
    schedule(() => {
      void cleanupLegacyNativeCacheKeys()
    })
  } catch (error) {
    reportNativeStorageError('hydrate', error)
  }
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

interface WriteOptions {
  /**
   * 只写 localStorage，不镜像到原生 Preferences。
   * 正文缓存体积大且可再生，镜像进 SharedPreferences 会拖慢启动时的 hydrate。
   */
  localOnly?: boolean
}

function mirrorToNative(storageKey: string, serialized: string): Promise<void> | null {
  if (!useNativePreferences) return null
  const send = () => Preferences.set({ key: storageKey, value: serialized }).catch((error: unknown) => {
    reportNativeStorageError('write', error)
  })
  if (!collectionKeys.has(storageKey.slice(PREFIX.length))) return send()
  // A replacement must also follow writes already dispatched to the bridge.
  const previous = pendingMirrors.get(storageKey)
  const next = previous ? previous.then(send) : send()
  pendingMirrors.set(storageKey, next)
  void next.finally(() => {
    if (pendingMirrors.get(storageKey) === next) pendingMirrors.delete(storageKey)
  })
  return next
}

export function saveWikiSettingsValue(settings: unknown): void {
  try {
    const serialized = JSON.stringify(settings)
    localStorage.setItem(WIKI_SETTINGS_STORAGE_KEY, serialized)
    void mirrorToNative(WIKI_SETTINGS_STORAGE_KEY, serialized)
  } catch (error) {
    log.storage.warn('Wiki settings write failed', error)
  }
}

function write(key: string, value: unknown, options?: WriteOptions): void {
  const storageKey = PREFIX + key
  try {
    const serialized = JSON.stringify(value)
    localStorage.setItem(storageKey, serialized)
    if (!options?.localOnly) void mirrorToNative(storageKey, serialized)
  } catch (error) {
    // 存储写满或被禁用时静默降级，不影响阅读
    log.storage.warn('localStorage write failed', error)
  }
}

/** 供正文缓存使用：写入失败时需要感知配额溢出并自行腾空间 */
export function writeRawOrThrow(key: string, serialized: string): void {
  localStorage.setItem(PREFIX + key, serialized)
}

export function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

/** 枚举本地已存在的业务键（去掉 newsnook: 前缀） */
export function listKeys(prefix = ''): string[] {
  const full = PREFIX + prefix
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key?.startsWith(full)) keys.push(key.slice(PREFIX.length))
  }
  return keys
}

export function removeLocalKeys(keys: string[]): void {
  for (const key of keys) {
    try {
      localStorage.removeItem(PREFIX + key)
    } catch {
      // 忽略单键删除失败，继续清理其余键
    }
  }
}

export function removeKeys(keys: string[]): void {
  removeLocalKeys(keys)
  for (const key of keys) {
    if (useNativePreferences) {
      void Preferences.remove({ key: PREFIX + key }).catch((error: unknown) => {
        reportNativeStorageError('remove', error)
      })
    }
  }
}

/**
 * localStorage 以 UTF-16 计费，用字符数 ×2 估算占用，
 * 统计口径与配额判断保持一致。
 */
function approxBytes(serialized: string): number {
  return serialized.length * 2
}

export function approxStoredBytes(key: string, serialized: string): number {
  return approxBytes(PREFIX + key) + approxBytes(serialized)
}

export function bytesOfKeys(keys: string[]): number {
  return keys.reduce((total, key) => {
    const raw = readRaw(key)
    return raw ? total + approxStoredBytes(key, raw) : total
  }, 0)
}

/** Persist a store subscription before reporting success; roll back a partial local write. */
export function saveSubscriptionState(prefs: unknown, enabledIds: string[], presets?: unknown): void {
  const values: Array<readonly [string, string]> = [['preferences', JSON.stringify(prefs)], ['enabled', JSON.stringify(enabledIds)]]
  if (presets !== undefined) values.push(['presets', JSON.stringify(presets)])
  const previous = values.map(([key]) => localStorage.getItem(PREFIX + key))
  try {
    values.forEach(([key, value]) => localStorage.setItem(PREFIX + key, value))
  } catch (error) {
    values.forEach(([key], index) => {
      try {
        const value = previous[index]
        if (value === null) localStorage.removeItem(PREFIX + key)
        else localStorage.setItem(PREFIX + key, value)
      } catch { /* Preserve the original storage error. */ }
    })
    throw error
  }
  values.forEach(([key, value]) => { void mirrorToNative(PREFIX + key, value) })
}

export function loadEnabledSources(): string[] | undefined {
  const stored = read<string[] | null>('enabled', null)
  return stored ?? undefined
}

export function saveEnabledSources(ids: string[]): void {
  write('enabled', ids)
}

/** 首启动画只完整播放一次，之后启动改用静态启动页 */
export function hasSeenStartupSplash(): boolean {
  return read<boolean>('splash-seen', false)
}

export function markStartupSplashSeen(): void {
  write('splash-seen', true)
}

/** 清除「已看过完整开场」标记，下次冷启动会再播完整动画（播完后仍会重新标记） */
export function clearStartupSplashSeen(): void {
  removeKeys(['splash-seen'])
}

/** 功能引导只自动播放一次；完成或跳过都算看过，「关于」页可随时重看（不清标记） */
export function hasSeenProductTour(): boolean {
  return read<boolean>('tour-seen', false)
}

export function markProductTourSeen(): void {
  write('tour-seen', true)
}

/** 调试用：清除标记后下次冷启动进首页会再次自动引导 */
export function clearProductTourSeen(): void {
  removeKeys(['tour-seen'])
}

export function loadPreferences(): unknown {
  return read<unknown>('preferences', null)
}

export function savePreferences(prefs: unknown): void {
  write('preferences', prefs)
}

export function loadAppUpdatePrefs(): unknown {
  return read('appUpdate', {})
}

export function saveAppUpdatePrefs(prefs: unknown): void {
  write('appUpdate', prefs)
}

export function loadPresetsState(): unknown {
  return read<unknown>('presets', null)
}

export function savePresetsState(state: unknown): void {
  write('presets', state)
}

export function loadSyncState(): unknown {
  return read<unknown>(SYNC_STATE_KEY, null)
}

export function saveSyncState(state: unknown): void {
  write(SYNC_STATE_KEY, state)
}

export function loadPersistedDeviceId(): string | null {
  const value = read<string | null>(DEVICE_ID_KEY, null)
  return typeof value === 'string' && value ? value : null
}

export function savePersistedDeviceId(deviceId: string): void {
  write(DEVICE_ID_KEY, deviceId)
}

export function clearSyncState(): void {
  removeKeys([SYNC_STATE_KEY, SYNC_JOURNAL_KEY])
}

export function loadSyncJournal(): unknown {
  return read<unknown>(SYNC_JOURNAL_KEY, null)
}

export function saveSyncJournal(journal: unknown): void {
  write(SYNC_JOURNAL_KEY, journal)
}

export function clearSyncJournal(): void {
  removeKeys([SYNC_JOURNAL_KEY])
}

/**
 * 首次同步前的本机安全快照：只存一份（新的覆盖旧的），只落 localStorage。
 * 它是「云端基线选错了想反悔」的兜底，不参与冷启动镜像，也不进普通备份文件。
 */
export function loadSyncSafetySnapshot(): unknown {
  return read<unknown>(SYNC_SAFETY_SNAPSHOT_KEY, null)
}

export function saveSyncSafetySnapshot(snapshot: unknown): void {
  write(SYNC_SAFETY_SNAPSHOT_KEY, snapshot, { localOnly: true })
}

export function clearSyncSafetySnapshot(): void {
  removeKeys([SYNC_SAFETY_SNAPSHOT_KEY])
}

/** 同步引导只提示一次；「稍后再说」与「去登录」都算已看过 */
export function hasSeenSyncOnboarding(): boolean {
  return read<boolean>(SYNC_ONBOARDING_KEY, false)
}

export function markSyncOnboardingSeen(): void {
  write(SYNC_ONBOARDING_KEY, true)
}

/** 风格选择引导只出现一次；确认与「稍后再说」都算已看过。升级到本版的用户没有此标记，因此都会看到。 */
export function hasSeenSchemeOnboarding(): boolean {
  return read<boolean>(SCHEME_ONBOARDING_KEY, false)
}

export function markSchemeOnboardingSeen(): void {
  write(SCHEME_ONBOARDING_KEY, true)
}

export function loadReadingPositions(): unknown {
  return read<unknown>(READING_POSITION_KEY, null)
}

export function saveReadingPositions(map: unknown): void {
  write(READING_POSITION_KEY, map, { localOnly: true })
}

/**
 * 备份恢复专用：把一组已校验过的业务键整段写回。恢复是整体覆盖语义，不做增量合并。
 *
 * 返回的 Promise 要等原生 Preferences 也落盘才 resolve：调用方随后会重载应用，
 * 不等待的话冷启动的 hydrateNativeStorage 可能拿旧值把刚恢复的配置盖回去。
 */
export async function writeRestoredKeys(entries: [string, unknown][]): Promise<void> {
  const mirrored: Promise<void>[] = []

  entries.forEach(([key, value]) => {
    const storageKey = PREFIX + key
    try {
      const serialized = JSON.stringify(value)
      localStorage.setItem(storageKey, serialized)
      if (collectionKeys.has(key)) {
        unavailable.delete(storageKey)
        replacements.set(key, (replacements.get(key) ?? 0) + 1)
        pendingIdSets.delete(key)
      }
      if (key === READING_POSITION_KEY) return
      const pending = mirrorToNative(storageKey, serialized)
      if (pending) mirrored.push(pending)
    } catch (error) {
      log.storage.warn('restore write failed', key, error)
    }
  })

  await Promise.all(mirrored)
}

export interface CachedList {
  items: Article[]
  cachedAt: number
  paging?: CachedPagingMeta
}

export interface CachedPagingMeta {
  /** Observed catalog URL; optional so legacy caches remain readable. */
  nextUrl?: string
  page?: number
  cursor?: string
  exhausted?: boolean
  /** Source-level cache compatibility token; mismatch means the cached list must be ignored. */
  sourceVersion?: string
}

export function cachedListMatchesSourceVersion(
  cached: CachedList | null,
  expectedVersion: string | undefined,
): boolean {
  return !expectedVersion || cached?.paging?.sourceVersion === expectedVersion
}

function compactCachedArticle(article: Article): Article {
  const { contentHtml: _contentHtml, ...metadata } = article
  return metadata
}

/** A syntactically valid cache can still contain unusable rows. Restore each
 * independently so one malformed item cannot abort the first React render. */
function decodeListArticle(raw: unknown): Article | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const item = raw as Partial<Article>
  if (typeof item.id !== 'string' || !item.id || typeof item.title !== 'string' ||
      typeof item.summary !== 'string' || typeof item.publishedAt !== 'number' ||
      !Number.isFinite(new Date(item.publishedAt).getTime()) || typeof item.hasRealDate !== 'boolean' ||
      typeof item.sourceId !== 'string' || !item.sourceId ||
      typeof item.sourceName !== 'string' || typeof item.sourceLabel !== 'string' ||
      typeof item.sourceGroup !== 'string' || !Object.prototype.hasOwnProperty.call(SOURCE_GROUPS, item.sourceGroup) ||
      typeof item.originUrl !== 'string') return null

  return cleanArticleMetadata(item as Article)
}

function cleanArticleMetadata(item: Article): Article {
  const article = compactCachedArticle(item)
  for (const key of ['image', 'audioUrl', 'videoUrl', 'neteaseDocId'] as const) {
    if (article[key] !== undefined && typeof article[key] !== 'string') delete article[key]
  }
  if (article.contentType !== undefined && article.contentType !== 'article' && article.contentType !== 'video') {
    delete article.contentType
  }
  const evidence = article.feedBodyEvidence
  if (evidence !== undefined && evidence !== 'declared' && evidence !== 'structured' && evidence !== 'teaser' && evidence !== 'unknown') {
    delete article.feedBodyEvidence
  }
  return article
}

function decodeListPaging(raw: unknown): CachedPagingMeta | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = raw as Partial<CachedPagingMeta>
  const paging: CachedPagingMeta = {}
  if (typeof value.nextUrl === 'string') paging.nextUrl = value.nextUrl
  if (typeof value.cursor === 'string') paging.cursor = value.cursor
  if (typeof value.sourceVersion === 'string') paging.sourceVersion = value.sourceVersion
  if (typeof value.page === 'number' && Number.isSafeInteger(value.page) && value.page >= 0) paging.page = value.page
  if (typeof value.exhausted === 'boolean') paging.exhausted = value.exhausted
  return paging
}

function readListCache(key: string, cleanInvalid = false): CachedList | null {
  const raw = readRaw(key)
  if (!raw) return null
  let entry: { at?: unknown; items?: unknown; paging?: unknown } | null
  try {
    entry = JSON.parse(raw)
  } catch {
    entry = null
  }
  if (typeof entry?.at !== 'number' || !Number.isFinite(new Date(entry.at).getTime()) ||
      !Array.isArray(entry.items) || !entry.items.length) {
    if (cleanInvalid) removeKeys([key])
    return null
  }
  if (Date.now() - entry.at > LIST_CACHE_MAX_AGE) {
    removeKeys([key])
    return null
  }

  const items: Article[] = []
  let compact = false
  for (const rawItem of entry.items) {
    const item = decodeListArticle(rawItem)
    if (!item) continue
    items.push(item)
    if (rawItem.contentHtml) compact = true
  }
  if (!items.length) {
    if (cleanInvalid) removeKeys([key])
    return null
  }
  const paging = decodeListPaging(entry.paging)
  // Only the existing maintenance pass may rewrite a mixed list with invalid records.
  if (compact && (cleanInvalid || items.length === entry.items.length)) {
    write(key, { at: entry.at, items, paging }, { localOnly: true })
  }
  return { items, cachedAt: entry.at, paging }
}

/**
 * 弱网优先出内容：只要没超过可用期就返回缓存，同时后台照常尝试刷新。
 */
export function loadCachedList(sourceId: string): CachedList | null {
  return readListCache(LIST_CACHE_PREFIX + sourceId)
}

const scheduleTask =
  typeof window !== 'undefined' && 'requestIdleCallback' in window
    ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 1500 })
    : (cb: () => void) => window.setTimeout(cb, 50)

export function saveCachedArticles(
  sourceId: string,
  items: Article[],
  paging?: CachedPagingMeta,
  cachedAt = Date.now(),
): void {
  const compactItems = items.slice(0, 160).map(compactCachedArticle)
  scheduleTask(() => {
    write(
      `${LIST_CACHE_PREFIX}${sourceId}`,
      { at: cachedAt, items: compactItems, paging },
      { localOnly: true },
    )
  })
}

// Absent is a healthy empty collection. Never treat unreadable storage, a
// truncated value, or a non-array as ownership of an empty collection.
function readCollection(key: string): unknown[] | null {
  const storageKey = PREFIX + key
  if (unavailable.has(storageKey)) return null
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw === null) return []
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function loadIdSetSnapshot(key: 'later' | 'read') {
  const rows = readCollection(key)
  const ids = rows?.filter(validId) ?? []
  return { items: new Set(ids), readable: rows !== null, complete: ids.length === rows?.length, revision: replacements.get(key) ?? 0 }
}

export function loadIdSet(key: 'later' | 'read'): Set<string> {
  return loadIdSetSnapshot(key).items
}

let saveIdSetTimer: ReturnType<typeof setTimeout> | null = null
const pendingIdSets = new Map<string, unknown[]>()

export function saveIdSet(key: 'later' | 'read', ids: Set<string>, initial?: ReturnType<typeof loadIdSetSnapshot>): void {
  if (initial && (!initial.readable || initial.revision !== (replacements.get(key) ?? 0))) return
  let list: unknown[] = ids === initial?.items ? [...ids] : [...ids].slice(-500)
  if (initial && !initial.complete) {
    if (ids === initial.items) return
    const original = readCollection(key)
    if (!original) return
    // This channel only appends. Merge the new IDs into what still exists,
    // never recreate or discard an unrelated record from our initial subset.
    const merged = new Set(original.filter(validId))
    for (const id of ids) if (!initial.items.has(id)) merged.add(id)
    list = [...merged].slice(-500)
    for (const value of original) if (!validId(value)) list.push(value)
  }
  pendingIdSets.set(key, list)
  if (saveIdSetTimer) return
  saveIdSetTimer = setTimeout(() => {
    saveIdSetTimer = null
    pendingIdSets.forEach((list, k) => {
      write(k, list)
    })
    pendingIdSets.clear()
  }, 250)
}

// Unlike the feed cache, v1 user backups allow just an ID and title. Keep
// these usable for offline body lookup without inventing an upstream URL.
function isSavedRow(raw: unknown): raw is Partial<Article> & Pick<Article, 'id' | 'title'> {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw) &&
    validId((raw as Partial<Article>).id) && typeof (raw as Partial<Article>).title === 'string'
}

function restoreLegacyArticle(row: Partial<Article> & Pick<Article, 'id' | 'title'>): Article {
  const validDate = typeof row.publishedAt === 'number' && Number.isFinite(new Date(row.publishedAt).getTime())
  return cleanArticleMetadata({
    ...row,
    summary: typeof row.summary === 'string' ? row.summary : '',
    publishedAt: validDate ? row.publishedAt! : 0,
    hasRealDate: validDate && row.hasRealDate === true,
    sourceId: typeof row.sourceId === 'string' ? row.sourceId : '',
    sourceName: typeof row.sourceName === 'string' ? row.sourceName : '',
    sourceLabel: typeof row.sourceLabel === 'string' ? row.sourceLabel : '',
    sourceGroup: typeof row.sourceGroup === 'string' && Object.prototype.hasOwnProperty.call(SOURCE_GROUPS, row.sourceGroup)
      ? row.sourceGroup : 'custom',
    originUrl: typeof row.originUrl === 'string' ? row.originUrl : '',
  })
}

/** Unlike list snapshots, v1 bodies can carry legacy HTML. Recover optional
 * fields only after verifying the identity associated with the storage key. */
export function restoreDurableArticle(raw: unknown, articleId: string): Article | null {
  if (!isSavedRow(raw) || raw.id !== articleId) return null
  const article = decodeListArticle(raw) ?? restoreLegacyArticle(raw)
  if (typeof raw.contentHtml === 'string') article.contentHtml = raw.contentHtml
  return article
}

export function decodeLaterRows(rows: unknown[] | null) {
  const items: Article[] = []
  let complete = rows !== null
  let exportable = complete
  for (const row of rows ?? []) {
    if (!isSavedRow(row)) {
      complete = exportable = false
      continue
    }
    const canonical = decodeListArticle(row)
    const item = canonical ?? restoreLegacyArticle(row)
    items.push(item)
    if (!canonical) complete = false
    // Defaults for omitted legacy fields are safe for export. A value actually
    // dropped or repaired is not a complete backup of the user's data.
    for (const key of Object.keys(row) as (keyof Article)[]) {
      if (key === 'contentHtml' && typeof row[key] === 'string') continue
      if (row[key] !== item[key]) complete = exportable = false
    }
  }
  return { items, complete, exportable, readable: rows !== null }
}

// A restore can replace the list before the old App unmounts. That instance
// no longer owns the persisted list, pending body fetches, or the pin index.
function laterGeneration() {
  const revision = replacements.get('later-items') ?? 0
  return () => revision === (replacements.get('later-items') ?? 0)
}

// Only an explicitly missing native list needs backfill. Complete lists use
// the usual idle save; legacy metadata must round-trip without added defaults.
function backfillLegacyLater(storageKey: string): void {
  const raw = readRaw('later-items')
  if (!raw) return
  let rows: unknown
  try {
    rows = JSON.parse(raw)
  } catch {
    return
  }
  if (!Array.isArray(rows)) return
  const { complete, exportable } = decodeLaterRows(rows)
  if (!complete && exportable && rows.every(row => !('contentHtml' in row))) {
    void mirrorToNative(storageKey, raw)
  }
}

export function loadLaterSnapshot() {
  return { ...decodeLaterRows(readCollection('later-items')), isCurrent: laterGeneration() }
}

export function loadLaterArticles(): Article[] {
  return loadLaterSnapshot().items
}

/** A partial collection must remain partial across restarts. Edit just the
 * requested row in place; never rewrite the visible subset as the entire list. */
export function editPartialLater(initial: ReturnType<typeof loadLaterSnapshot>, id: string, added?: Article): boolean {
  const key = 'later-items'
  if (!initial.readable || !initial.isCurrent()) return false
  const rows = readCollection(key)
  if (!rows) return false
  const next: unknown[] = added ? [compactCachedArticle(added)] : []
  let count = next.length
  for (const row of rows) {
    if (isSavedRow(row)) {
      if (row.id === id) continue
      if (added && ++count > 100) continue
    }
    next.push(row)
  }
  try {
    const serialized = JSON.stringify(next)
    localStorage.setItem(PREFIX + key, serialized)
    void mirrorToNative(PREFIX + key, serialized)
    return true
  } catch {
    return false
  }
}

export function saveLaterArticles(items: Article[], initial?: ReturnType<typeof loadLaterSnapshot>): void {
  if (initial && !initial.complete) return
  const isCurrent = initial?.isCurrent ?? laterGeneration()
  const compactItems = (items === initial?.items ? items : items.slice(0, 100)).map(compactCachedArticle)
  scheduleTask(() => {
    if (isCurrent()) write('later-items', compactItems)
  })
}

export function clearListCache(): void {
  removeKeys(listKeys(LIST_CACHE_PREFIX))
}

export function listCacheStats(): { count: number; bytes: number } {
  const keys = listKeys(LIST_CACHE_PREFIX).filter((key) => readListCache(key, true))
  return { count: keys.length, bytes: bytesOfKeys(keys) }
}
