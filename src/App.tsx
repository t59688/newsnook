import { supportsDrawNotification, useAfterFirstDraw } from './hooks/useAfterFirstDraw'
import { useNativeBackSubscription } from './hooks/useNativeBackSubscription'
import { lazy, memo, startTransition, Suspense, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

import { AppShell } from './components/AppShell'
import { ReaderEntranceShell } from './components/ReaderEntranceShell'
import { StartupPending } from './components/StartupReadiness'
import { useStartupBlocker, useStartupReady } from './hooks/useStartupReadiness'
import { BrowserLauncher } from './features/browser/BrowserLauncher'
import { openBrowserWithUrl } from './features/browser/browserOpen'
import { DlnaCastBanner } from './components/DlnaCastBanner'
import { OpenInAppBanner } from './components/OpenInAppBanner'
import { DesktopSidebar } from './components/DesktopSidebar'
import { NavDrawer } from './components/NavDrawer'
import { NavDrawerOpenContext } from './lib/navDrawerContext'
import { TabBar, type TabKey } from './components/TabBar'
import { SchemeOnboardingPrompt } from './components/SchemeOnboardingPrompt'
import { SyncOnboardingPrompt } from './features/account/SyncOnboardingPrompt'
import { useAccount } from './features/account/useAccount'
import { syncRouteFromAppUrl } from './features/sync/nativeNotification'
import { checkWatchedSources } from './features/sourceWatch/runtime'
import { supportsNativeSourceWatch } from './features/sourceWatch/eligibility'
import { WatchBanner } from './features/sourceWatch/WatchBanner'
import { muteWatchBannersForNotificationOpen } from './features/sourceWatch/announcements'
import { loadWatchState, markWatchArticleRead, updateWatchArticlePreview } from './features/sourceWatch/store'
import { useWatchUnreadCount } from './features/sourceWatch/useWatchUnreadCount'
import { importNativeWatchEvents, syncNativeWatchRules } from './features/sourceWatch/native'
import { toastForSyncEvent, syncStatusCaption, type SyncToastModel } from './features/sync/notifier'
import { useCloudSync } from './features/sync/useCloudSync'
import { SyncToast } from './components/SyncToast'
import { useFeeds } from './hooks/useFeeds'
import { useIsWide } from './hooks/useMediaQuery'
import { usePreferences } from './hooks/usePreferences'
import { ArticleImagePolicyProvider } from './hooks/useArticleImages'
import { sanitizeForPersistence } from './features/account/secretStore'
import { saveSubscriptionState } from './lib/storage'
import { usePresets } from './hooks/usePresets'
import {
  bodyCacheStats,
  hasCachedBody,
  listCachedArticles,
  saveCachedBody,
  setBodyPinned,
  syncBodyPins,
} from './lib/bodyCache'
import { sortArticles } from './lib/feedPagination'
import { recoverAppScrollAfterNavigation } from './lib/gestureStyles'
import { dismissTopHardwareBackLayer } from './lib/hardwareBackStack'
import { useLaterArticles } from './hooks/useLaterArticles'
import { log } from './lib/logger'
import { scheduleAfterPaint, scheduleIdleWork } from './lib/idleWork'
import { startCatalogMaintenance } from './features/rssCatalog/maintenance'
import {
  buildReadingProfile,
  collectReadArticles,
  rankRecommendations,
  recommendationReadiness,
  scopeSignalsToSources,
} from './lib/recommend'
import { withArticlePreviewImage } from './lib/articlePreview'
import {
  isAndroidBrowser,
  preferredOpenInAppUrl,
  shareTokenFromAppUrl,
} from './lib/appDeepLink'
import {
  articleFromSharePayload,
  clearShareLocation,
  decodeShareToken,
  shareTokenFromPath,
  type SharePayload,
} from './lib/shareLink'
import {
  hasSeenProductTour,
  hasSeenSchemeOnboarding,
  hasSeenSyncOnboarding,
  listCacheStats,
  loadEnabledSources,
  loadIdSetSnapshot,
  markSchemeOnboardingSeen,
  markSyncOnboardingSeen,
  saveEnabledSources,
  saveIdSet,
} from './lib/storage'
import { chineseDate } from './lib/time'
import type { Article } from './lib/types'
import { shouldShowSchemeOnboarding } from './lib/schemeOnboarding'
import { THEME_MODES, THEME_SCHEMES, schemeSeedColors, type ThemeMode, type ThemeScheme } from './lib/theme'
import { FeedScreen } from './screens/FeedScreen'
import { formatSiteBrandName, formatSiteDisplayName, getSiteCleanDomain } from './features/siteCatalog/uiUtils'
import { buildCmsShelf } from './features/siteCatalog/starterSelection'
import { cmsOfficialPlaybackUrl } from './features/siteCatalog/curatedVideoCatalog'
import { useCmsStarterSelection } from './features/siteCatalog/useCmsStarterSelection'
import { clearReadingHistory, listReadingHistory, migrateCachedReadingHistory, recordArticleRead, removeReadingHistory, removeReadingHistories, restoreReadingHistories, type ReadingHistoryEntry } from './features/readingHistory/store'
import type { LinuxDoTopicSummary } from './features/linuxdo/types'
import type { ZhihuEntityRef } from './features/zhihu/types'
import { ConfirmDialog, OptionPickerDialog } from './components/ConfirmDialog'
import {
  BRAND_TITLE,
  CurrentEasterEgg,
  EasterEggShell,
  useEasterEggTrigger,
} from './features/easterEgg'
import { proxyModeLabel } from './features/proxy/config'
import { loadActiveSiteId, saveActiveSiteId } from './features/sites/layoutState'
import type { SiteId } from './features/sites/types'
import { useProductTour } from './features/productTour/useProductTour'
import { useAppUpdate } from './features/appUpdate/useAppUpdate'
import { usePrestore } from './features/prestore/usePrestore'
import {
  translationDisplayModeLabel,
  translationLanguageLabel,
  translationProviderLabel,
} from './features/translation/config'
import { resolveAiFeatureConfig } from './features/translation/aiConfig'
import { readAloudEngineLabel } from './features/readAloud/config'
import { FAVORITES_CATEGORY_ID, RECOMMEND_CATEGORY_ID, type CategoryId } from './sources/categories'
import { applySnapshotToPrefs, removeSourcesFromPresets } from './sources/presets'
import {
  FOLLOWS_ENABLED_SOURCES,
  isAggregateCategoryId,
  FONT_FAMILY_OPTIONS,
  FONT_SCALE_OPTIONS,
  addCustomCategory,
  addCustomSource,
  addSourcesToCategory,
  allRegisteredSources,
  automaticSourceIds,
  batchImportSourcesAndCategories,
  defaultFeedCategoryId,
  deleteCustomCategory,
  deleteCustomSource,
  deleteCustomSources,
  recommendationScopeSourceIds,
  renameCategory,
  removeCategorySource,
  resetCategoryLayout,
  resetCategorySources,
  resetTypography,
  setAutoRefreshOnCategorySwitch,
  setCategoryOrder,
  moveCategory,
  moveSourceBetweenCategories,
  moveSourcesToCategory,
  moveCmsSource,
  setEinkMode,
  setHomeFeedLayout,
  setPrestoreEnabled,
  setPrestorePerSourceLimit,
  setRecommendEnabled,
  setSidebarMode,
  setSourceSectionCollapsed,
  setWifiOnlyAutoLoadMedia,
  setArticleImageMode,
  selectThemeScheme,
  setCustomSchemeColors,
  setThemeMode,
  sourceIdsForCategoryWithPrefs,
  toggleCategorySource,
  toggleFavoriteSource,
  toggleCategoryVisible,
  updateCustomCategory,
  updateCustomSource,
  renameSource,
  updateTypography,
  visibleCategories,
  withFavoriteCategory,
  withRecommendCategory,
  type TypographyPrefs,
} from './sources/preferences'
import { SITES, SOURCES, findSite, findSource, makeCustomSourceId } from './sources/registry'
import { findSubscriptionDuplicate, replaceCustomSourceInstance, setCustomSourcePaused, setCustomSourcesPaused } from './features/feedDiscovery/subscriptionActions'
import { lazyScreen } from './lib/lazyScreen'
import { settingsBackRoute, type SettingsRoute } from './lib/settingsNavigation'

// The home feed is the only tab required for a normal cold start.
// The wiki pane is inactive until a user selects text or opens wiki settings.
const WikiSelectionLayer = lazy(() => import('./features/wiki/WikiSelectionLayer').then(module => ({ default: module.WikiSelectionLayer })))
const MeScreen = lazyScreen(() => import('./screens/MeScreen').then(module => ({ default: module.MeScreen })))
const SiteScreen = lazyScreen(() => import('./screens/SiteScreen').then(module => ({ default: module.SiteScreen })))
// Update release notes use Markdown parsing, which is not needed until a dialog opens.
const UpdateDialog = lazy(() => import('./features/appUpdate/UpdateDialog').then(module => ({ default: module.UpdateDialog })))

const AboutScreen = lazyScreen(() => import('./screens/settings/AboutScreen').then(module => ({ default: module.AboutScreen })))
const AccountSyncScreen = lazyScreen(() => import('./screens/settings/AccountSyncScreen').then(module => ({ default: module.AccountSyncScreen })))
const ChangelogScreen = lazyScreen(() => import('./screens/settings/ChangelogScreen').then(module => ({ default: module.ChangelogScreen })))
const OpenSourceScreen = lazyScreen(() => import('./screens/settings/OpenSourceScreen').then(module => ({ default: module.OpenSourceScreen })))
const AppearanceScreen = lazyScreen(() => import('./screens/settings/AppearanceScreen').then(module => ({ default: module.AppearanceScreen })))
const CustomSchemeScreen = lazyScreen(() => import('./screens/settings/CustomSchemeScreen').then(module => ({ default: module.CustomSchemeScreen })))
const CategorySettingsScreen = lazyScreen(() => import('./screens/settings/CategorySettingsScreen').then(module => ({ default: module.CategorySettingsScreen })))
const CategorySourcesScreen = lazyScreen(() => import('./screens/settings/CategorySourcesScreen').then(module => ({ default: module.CategorySourcesScreen })))
const CategoryEditScreen = lazyScreen(() => import('./screens/settings/CategoryEditScreen').then(module => ({ default: module.CategoryEditScreen })))
const CustomSourcesScreen = lazyScreen(() => import('./screens/settings/CustomSourcesScreen').then(module => ({ default: module.CustomSourcesScreen })))
const HistoryScreen = lazyScreen(() => Promise.all([
  import('./screens/settings/HistoryScreen'),
  import('./styles/history-editorial.css'),
]).then(([module]) => ({ default: module.HistoryScreen })))
const LaterScreen = lazyScreen(() => import('./screens/settings/LaterScreen').then(module => ({ default: module.LaterScreen })))
const LocalSearchScreen = lazyScreen(() => import('./screens/settings/LocalSearchScreen').then(module => ({ default: module.LocalSearchScreen })))
const SourceWatchScreen = lazyScreen(() => Promise.all([
  import('./screens/settings/SourceWatchScreen'),
  import('./styles/source-watch.css'),
]).then(([module]) => ({ default: module.SourceWatchScreen })))
const PresetListScreen = lazyScreen(() => import('./screens/settings/PresetListScreen').then(module => ({ default: module.PresetListScreen })))
const StorageScreen = lazyScreen(() => import('./screens/settings/StorageScreen').then(module => ({ default: module.StorageScreen })))
const TypographyScreen = lazyScreen(() => import('./screens/settings/TypographyScreen').then(module => ({ default: module.TypographyScreen })))
const TranslationScreen = lazyScreen(() => import('./screens/settings/TranslationScreen').then(module => ({ default: module.TranslationScreen })))
const ReadAloudScreen = lazyScreen(() => import('./screens/settings/ReadAloudScreen').then(module => ({ default: module.ReadAloudScreen })))
const AiSettingsScreen = lazyScreen(() => import('./screens/settings/AiSettingsScreen').then(module => ({ default: module.AiSettingsScreen })))
const ProxyScreen = lazyScreen(() => import('./screens/settings/ProxyScreen').then(module => ({ default: module.ProxyScreen })))
const ChannelsScreen = lazyScreen(() => import('./screens/ChannelsScreen').then(module => ({ default: module.ChannelsScreen })))

// The global read-aloud controller is not needed until a reader or voice
// settings screen has been visited. Keep its media/translation dependencies
// outside the initial home module graph.
const GlobalReadAloudBar = lazy(() =>
  import('./features/readAloud/ReadAloudBar').then(module => ({
    default: module.GlobalReadAloudBar,
  })),
)

const FeedStoreScreen = lazyScreen(() => import('./screens/settings/FeedStoreScreen').then((module) => ({ default: module.FeedStoreScreen })))

const BookShelf = lazyScreen(() =>
  import('./features/ebook/BookShelf').then((module) => ({ default: module.BookShelf })),
)

const ReaderScreen = lazyScreen(() =>
  import('./screens/ReaderScreen').then((module) => ({
    default: module.ReaderScreen,
  })),
)

const ZhihuWorkspace = lazy(() =>
  import('./features/zhihu/ui/ZhihuWorkspace').then((module) => ({
    default: module.ZhihuWorkspace,
  })),
)

const LinuxDoWorkspace = lazy(() =>
  import('./features/linuxdo/ui/LinuxDoWorkspace').then((module) => ({
    default: module.LinuxDoWorkspace,
  })),
)

// Warm local page code after the first usable frame, one idle turn at a time.
// Importing a screen does not mount it or start its data requests.
const navigationScreens = [
  // Reader is the first destination from the feed. Warm its module graph before
  // settings screens so the first article tap never waits behind idle imports.
  ReaderScreen, FeedStoreScreen, MeScreen, AppearanceScreen, TypographyScreen,
  CategorySettingsScreen, CustomSourcesScreen, LaterScreen, HistoryScreen,
  LocalSearchScreen, PresetListScreen, CategorySourcesScreen, CategoryEditScreen,
  CustomSchemeScreen, StorageScreen, TranslationScreen, ReadAloudScreen,
  AiSettingsScreen, ProxyScreen, AccountSyncScreen, AboutScreen,
  ChangelogScreen, OpenSourceScreen, ChannelsScreen, SiteScreen,
]

const DEFAULT_ENABLED = SOURCES.filter((source) => source.enabled).map((source) => source.id)

function emptyCacheSnapshot() {
  return {
    bodies: { count: 0, bytes: 0, pinned: 0, pinnedBytes: 0 },
    lists: { count: 0, bytes: 0 },
    history: [] as ReturnType<typeof listCachedArticles>,
  }
}

function readCacheSnapshot() {
  return {
    bodies: bodyCacheStats(),
    lists: listCacheStats(),
    history: listCachedArticles(30),
  }
}

interface BodyPrefetchTask {
  article: Article
  signal: AbortSignal
  shouldPin: () => boolean
  onCacheChange: (article?: Article) => void
  extraSources?: import('./sources/registry').NewsSource[]
}

const bodyPrefetchQueue: BodyPrefetchTask[] = []
const queuedBodyTasks = new Map<string, BodyPrefetchTask>()
let activeBodyPrefetches = 0
const BODY_PREFETCH_CONCURRENCY = 2

function drainBodyPrefetchQueue(): void {
  while (activeBodyPrefetches < BODY_PREFETCH_CONCURRENCY && bodyPrefetchQueue.length) {
    const task = bodyPrefetchQueue.shift()!
    activeBodyPrefetches += 1

    void (async () => {
      try {
        // 排队期间已被移出稍后读，不再为未浏览内容消耗弱网流量。
        if (task.signal.aborted || !task.shouldPin()) return
        // Article extraction pulls in Readability, HTML parsing and media sniffing.
        // Defer all of that until an actual offline-body prefetch is requested.
        const { resolveArticleBody } = await import('./lib/resolveBody')
        if (task.signal.aborted || !task.shouldPin()) return
        const resolved = await resolveArticleBody(task.article, task.signal, task.extraSources, undefined, { runtimeMedia: false })
        if (task.signal.aborted || !task.shouldPin()) return
        if (resolved.bodySource === 'video') return
        const previewArticle = withArticlePreviewImage(task.article, resolved.contentHtml, resolved.image)
        const cached = saveCachedBody(
          previewArticle,
          {
            html: resolved.contentHtml,
            bodySource: resolved.bodySource,
          },
          { pinned: true },
        )
        if (cached) task.onCacheChange(previewArticle)
      } catch {
        // 离线或抽取失败时静默跳过；下次启动、重新收藏或实际阅读时会再试。
      } finally {
        if (queuedBodyTasks.get(task.article.id) === task) queuedBodyTasks.delete(task.article.id)
        activeBodyPrefetches -= 1
        drainBodyPrefetchQueue()
      }
    })()
  }
}

/** 稍后读是明确的离线意图，限并发补齐正文，避免弱网下同时发起大量请求。 */
function prefetchBody(task: BodyPrefetchTask): void {
  if (task.article.contentType === 'video') return
  if (hasCachedBody(task.article.id)) {
    setBodyPinned(task.article.id, task.shouldPin())
    task.onCacheChange()
    return
  }
  const existing = queuedBodyTasks.get(task.article.id)
  if (existing && !existing.signal.aborted) return

  queuedBodyTasks.set(task.article.id, task)
  bodyPrefetchQueue.push(task)
  drainBodyPrefetchQueue()
}

const attachNativeBack = (dispatch: () => void) => CapacitorApp.addListener('backButton', dispatch)

// Keep the mounted feed (and its scroll position) during reader navigation.
// On return React receives the latest rows, read ids and callbacks in one render.
const FeedSurface = memo(function FeedSurface({ children }: {
  covered: boolean
  browserOpen: boolean
  children: ReactNode
}) {
  return children
}, (prev, next) => next.covered && prev.browserOpen === next.browserOpen)

export default function App() {
  const { prefs, resolvedTheme, update, replaceFromSync: replacePreferences } = usePreferences()
  const [launchUrlReady, setLaunchUrlReady] = useState(() => !Capacitor.isNativePlatform())
  const [browserOpen, setBrowserOpen] = useState(false)
  useStartupBlocker(!launchUrlReady)
  const startupReady = useStartupReady()
  const backgroundReady = useAfterFirstDraw(startupReady)
  useEffect(() => {
    if (!backgroundReady) return
    return startCatalogMaintenance()
  }, [backgroundReady])
  useEffect(() => {
    if (!startupReady) return
    let active = true
    let index = 0
    let cancelIdle = () => {}
    let timer: number | undefined
    const next = () => {
      if (!active || index >= navigationScreens.length) return
      const screen = navigationScreens[index++]
      cancelIdle = scheduleIdleWork(() => {
        void screen.preload()
          .catch(error => log.app.debug('Screen preload deferred', error))
          .finally(() => {
            // Leave the first interaction free of the settings module graph.
            if (active && index < navigationScreens.length) {
              timer = window.setTimeout(next, index === 1 ? 3000 : 250)
            }
          })
      })
    }
    next()
    return () => { active = false; window.clearTimeout(timer); cancelIdle() }
  }, [startupReady])
  const speedReadConfig = useMemo(
    () => resolveAiFeatureConfig({ ai: prefs.translation.ai }, 'speedRead'),
    [prefs.translation.ai],
  )
  // The speech singleton does not exist at cold startup. The reader initializes
  // it with current preferences when opened; only subsequent preference changes
  // need to reach an already-active speech session.
  const readAloudPrefsRef = useRef({ readAloud: prefs.readAloud, ai: prefs.translation.ai })
  useEffect(() => {
    const previous = readAloudPrefsRef.current
    if (previous.readAloud === prefs.readAloud && previous.ai === prefs.translation.ai) return
    readAloudPrefsRef.current = { readAloud: prefs.readAloud, ai: prefs.translation.ai }
    let active = true
    void import('./features/readAloud/service').then(({ updateActiveReadAloudPreferences }) => {
      if (active) void updateActiveReadAloudPreferences(prefs.readAloud, prefs.translation.ai)
    }).catch(error => log.app.warn('Failed to update read-aloud preferences', error))
    return () => { active = false }
  }, [prefs.readAloud, prefs.translation.ai])

  const [wikiReady, setWikiReady] = useState(false)
  const [wikiSettingsRequest, setWikiSettingsRequest] = useState(0)

  const [tab, setTab] = useState<TabKey>('today')
  const booksReturnTab = useRef<'today' | 'me'>('today')
  const leaveBooks = useCallback(() => setTab(booksReturnTab.current), [])
  const [activeSiteId, setActiveSiteId] = useState<SiteId | null>(() => loadActiveSiteId())
  const siteBackHandlerRef = useRef<(() => boolean) | null>(null)
  const leaveActiveSite = useCallback(() => {
    saveActiveSiteId(null)
    setActiveSiteId(null)
  }, [])
  const [todayPullRefreshSeq, setTodayPullRefreshSeq] = useState(0)
  const [navDrawerOpen, setNavDrawerOpen] = useState(false)
  const openNavDrawerFromChrome = useCallback(() => setNavDrawerOpen(true), [])
  const isWide = useIsWide()
  /** 侧边栏模式 chrome：设备设置且移动端布局；桌面保留常驻侧栏。 */
  const sidebarChrome = Boolean(prefs.sidebarMode) && !isWide
  useEffect(() => {
    if (!sidebarChrome || activeSiteId) setNavDrawerOpen(false)
  }, [sidebarChrome, activeSiteId])
  const [categoryId, setCategoryId] = useState<CategoryId>(
    () => defaultFeedCategoryId(visibleCategories(prefs)),
  )
  const [settingsRoute, commitSettingsRoute] = useState<SettingsRoute | null>(null)
  // Navigation is an urgent user action: commit the route synchronously so the
  // Suspense boundary can show feedback immediately even when the page is cold.
  const setSettingsRoute = useCallback((route: SettingsRoute | null) => {
    commitSettingsRoute(route)
  }, [])
  const appUpdate = useAppUpdate({ settingsOpen: settingsRoute != null })
  const watchUnreadCount = useWatchUnreadCount()
  const [focusReturnRoute, setFocusReturnRoute] = useState<SettingsRoute | null>(null)
  const [enabledIds, setEnabledIds] = useState<string[]>(() => loadEnabledSources() ?? DEFAULT_ENABLED)
  useEffect(() => {
    if (!startupReady) return
    const sources = allRegisteredSources(prefs)
    let disposed = false
    let timer: ReturnType<typeof setInterval> | undefined
    let previousSchedule = ''
    let previousNativeRules = ''

    const checkWhenVisible = () => {
      if (disposed || document.visibilityState !== 'visible') return
      // Native events are reconciled first, so a foreground fetch cannot
      // re-discover them before the Android inbox has been imported.
      void importNativeWatchEvents(sources).catch(() => 0).then(imported => {
        if (disposed || document.visibilityState !== 'visible') return
        // Native RSS only knows title and URL. Reparse the newly imported
        // source once with the existing foreground adapter so the inbox can
        // display the same image, summary and publication time as the home feed.
        // This never fetches unmonitored sources or adds extra alerts.
        const hydrateIds = imported > 0
          ? new Set(loadWatchState().events.filter(event =>
              !event.article.hasRealDate && event.article.id === event.key,
            ).map(event => event.sourceId))
          : undefined
        void checkWatchedSources(sources, false, hydrateIds)
      })
    }
    const configure = () => {
      if (disposed) return
      const state = loadWatchState()
      const watched = sources.filter(source => !source.paused && state.rules.some(rule => rule.sourceId === source.id && rule.enabled))
      const eligible = watched.filter(supportsNativeSourceWatch)
      const nativeRules = eligible.map(source => ({
        id: source.id, name: source.name, url: source.url,
        mode: state.rules.find(rule => rule.sourceId === source.id)?.mode || 'inbox',
        seen: (state.cursors[source.id] || []).map(key => key.slice(source.id.length + 1)),
      }))
      const nativeSignature = JSON.stringify([nativeRules, state.intervalMinutes, state.quietHours, state.wifiOnly])
      if (nativeSignature !== previousNativeRules) {
        previousNativeRules = nativeSignature
        void syncNativeWatchRules(nativeRules, state.intervalMinutes, state.quietHours, state.wifiOnly)
          .then(() => window.dispatchEvent(new Event('newsnook:source-watch-native-synced')))
          .catch(error => log.app.warn('Android source-watch schedule sync failed', error))
      }
      const scheduleSignature = JSON.stringify([watched.map(source => source.id), state.intervalMinutes])
      if (scheduleSignature === previousSchedule) return
      previousSchedule = scheduleSignature
      if (timer) clearInterval(timer)
      timer = undefined
      if (watched.length) {
        timer = setInterval(checkWhenVisible, 60000)
        checkWhenVisible()
      }
    }
    const visible = () => { if (document.visibilityState === 'visible') checkWhenVisible() }
    window.addEventListener('newsnook:source-watch-changed', configure)
    document.addEventListener('visibilitychange', visible)
    configure()
    // Native jobs may have found new articles while the WebView was suspended,
    // even when all watch rules were disabled in the meantime.
    void importNativeWatchEvents(sources).catch(() => {})
    return () => {
      disposed = true
      if (timer) clearInterval(timer)
      window.removeEventListener('newsnook:source-watch-changed', configure)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [prefs, startupReady])
  const presets = usePresets({
    prefs,
    enabledIds,
    updatePrefs: update,
    setEnabledIds,
  })
  /**
   * 账户与云同步都是纯附加能力：未登录时 `useCloudSync` 不创建引擎、不发任何请求，
   * 下面所有阅读、解析、缓存逻辑与它们完全解耦。
   */
  const account = useAccount()
  const syncRuntime = useMemo(
    () => ({ prefs, enabledIds, presets: presets.state }),
    [prefs, enabledIds, presets.state],
  )
  const [syncToast, setSyncToast] = useState<SyncToastModel | null>(null)
  const handleSyncEvent = useCallback((event: Parameters<typeof toastForSyncEvent>[0]) => {
    const toast = toastForSyncEvent(event)
    if (toast) setSyncToast(toast)
  }, [])
  const cloudSync = useCloudSync({
    account: account.status === 'authenticated' ? account.adapter : null,
    authenticated: account.status === 'authenticated',
    runtime: syncRuntime,
    replacePreferences,
    replaceEnabledIds: setEnabledIds,
    replacePresets: presets.replaceFromSync,
    onEvent: handleSyncEvent,
  })
  const [syncOnboardingSeen, setSyncOnboardingSeen] = useState(() => hasSeenSyncOnboarding())
  const dismissSyncOnboarding = useCallback(() => {
    markSyncOnboardingSeen()
    setSyncOnboardingSeen(true)
  }, [])
  const [schemeOnboardingSeen, setSchemeOnboardingSeen] = useState(() => hasSeenSchemeOnboarding())
  const schemeOnboardingCloserRef = useRef<(() => boolean) | null>(null)
  const confirmSchemeOnboarding = useCallback(
    (scheme: typeof prefs.scheme) => {
      update((prev) => selectThemeScheme(prev, scheme))
      markSchemeOnboardingSeen()
      setSchemeOnboardingSeen(true)
    },
    [update],
  )
  const dismissSchemeOnboarding = useCallback(() => {
    markSchemeOnboardingSeen()
    setSchemeOnboardingSeen(true)
  }, [])
  const openAccountSync = useCallback(() => {
    setTab('me')
    setSettingsRoute({ name: 'account-sync' })
  }, [setSettingsRoute])
  /**
   * 冷启动深链 `/a/<token>`：本地解码后直接进阅读器（正文仍走 resolveBody 站内抽取）。
   * 显式写成 lazy initializer，token 也留一份给「在 App 中打开」引导条拼深链。
   * `sharedEntry` 为 null = 普通访问；`payload` 为 null = token 损坏，
   * 给中文提示后停在首页。query（如卡片页逃生门的 `?app=1`）不影响 pathname 解码。
   */
  const [sharedEntry] = useState<{ token: string; payload: SharePayload | null } | null>(() => {
    const pathname = typeof window === 'undefined' ? '' : window.location.pathname
    const token = shareTokenFromPath(pathname)
    if (!token) return null
    return { token, payload: decodeShareToken(token) }
  })
  const [reading, setReading] = useState<Article | null>(() => {
    if (!sharedEntry?.payload) return null
    return articleFromSharePayload(sharedEntry.payload, prefs.customSources)
  })
  const readingRef = useRef(reading)
  readingRef.current = reading
  const [readerShellOnly, setReaderShellOnly] = useState(false)
  const readerEntranceSeq = useRef(0)
  const [deepLinkError, setDeepLinkError] = useState(sharedEntry?.payload === null)

  const [readAloudUiEnabled, setReadAloudUiEnabled] = useState(() => Boolean(reading))
  useEffect(() => {
    if (reading || tab === 'books' || settingsRoute?.name === 'read-aloud') setReadAloudUiEnabled(true)
  }, [reading, settingsRoute?.name, tab])

  useEffect(() => {
    if (!sharedEntry) return
    if (sharedEntry.payload === null) {
      log.app.warn('share deep link rejected: token corrupted or truncated')
    } else {
      log.app.info('share deep link opened', sharedEntry.payload.sourceId)
    }
  }, [sharedEntry])
  /** 墨水屏中区进设置时暂存文章，从「我的」返回时恢复阅读 */
  const [translationReturnBook, setTranslationReturnBook] = useState<string | null>(null)
  const clearTranslationBookReturn = useCallback(() => setTranslationReturnBook(null), [])
  const [readerReturnArticle, setReaderReturnArticle] = useState<Article | null>(null)
  const [readerReturnSiteId, setReaderReturnSiteId] = useState<SiteId | null>(null)
  const readerOverlayCloserRef = useRef<(() => boolean) | null>(null)
  const [eggOpen, setEggOpen] = useState(false)
  const openEgg = useCallback(() => setEggOpen(true), [])
  const { onTap: onBrandTap } = useEasterEggTrigger(openEgg)
  const [focusSourceId, setFocusSourceId] = useState<string | null>(null)
  const [categoryFilterSourceId, setCategoryFilterSourceId] = useState<string | null>(null)

  /**
   * 功能引导：首次进首页（启动页撤除后）自动播放一次；「关于」页可重看。
   * ready 限定在无遮挡层的「速闻」页，分享深链冷启动等场景会等回到首页再播。
   */
  const tourFinish = useCallback(() => setTab('today'), [])
  const { start: startProductTourNow, stopIfActive: stopProductTourIfActive } = useProductTour({
    ready:
      tab === 'today' &&
      !activeSiteId &&
      !reading &&
      !settingsRoute &&
      !focusSourceId &&
      !eggOpen &&
      !deepLinkError &&
      schemeOnboardingSeen,
    setTab,
    onFinish: tourFinish,
  })

  const replayProductTour = useCallback(() => {
    setSettingsRoute(null)
    setFocusSourceId(null)
    setTab('today')
    startProductTourNow()
  }, [setSettingsRoute, startProductTourNow])
  const [initialRead] = useState(() => loadIdSetSnapshot('read'))
  const [readIds, setReadIds] = useState(initialRead.items)
  /** 推荐排序经 ref 读取已读集合：打开文章返回时不重排，避免列表跳动 */
  const readIdsRef = useRef(readIds)
  readIdsRef.current = readIds
  const [readingHistory, setReadingHistory] = useState<ReadingHistoryEntry[]>(() => listReadingHistory())
  const [historyLinuxDoTarget, setHistoryLinuxDoTarget] = useState<LinuxDoTopicSummary | null>(null)
  const [historyZhihuTarget, setHistoryZhihuTarget] = useState<ZhihuEntityRef | null>(null)
  const [cacheSnapshot, setCacheSnapshot] = useState(emptyCacheSnapshot)
  const cacheSnapshotReadyRef = useRef(false)
  const refreshCacheSnapshot = useCallback(() => {
    cacheSnapshotReadyRef.current = true
    setCacheSnapshot(readCacheSnapshot())
    setReadingHistory(migrateCachedReadingHistory(listCachedArticles(500), readIdsRef.current))
  }, [])
  const notifyCacheChange = useCallback(() => {
    // 首屏不主动扫正文/列表统计；等「我的 / 存储 / 历史」真正需要时再计算
    if (!cacheSnapshotReadyRef.current) return
    setCacheSnapshot(readCacheSnapshot())
  }, [])
  const { later, laterRef, laterComplete, laterReadable, isLaterCurrent, toggleLater, removeLater } = useLaterArticles(notifyCacheChange)

  useEffect(() => {
    const needsSnapshot =
      tab === 'me' ||
      settingsRoute?.name === 'storage' ||
      settingsRoute?.name === 'history' ||
      settingsRoute?.name === 'later' ||
      settingsRoute?.name === 'local-search'
    if (!needsSnapshot) return
    refreshCacheSnapshot()
  }, [tab, settingsRoute, refreshCacheSnapshot])

  const regularCategories = useMemo(() => visibleCategories(prefs), [prefs])

  /**
   * 推荐候选池：严格取当前预设启用的全部信源（可见分类并集，综合贡献频道启用列表）。
   * 以内容 key 记忆 Set，避免无关偏好变化（如排版）触发就绪判定与画像重算。
   */
  const recommendScopeKey = useMemo(
    () => recommendationScopeSourceIds(prefs, enabledIds).join('|'),
    [prefs, enabledIds],
  )
  const recommendScope = useMemo(
    () => new Set(recommendScopeKey ? recommendScopeKey.split('|') : []),
    [recommendScopeKey],
  )

  /**
   * 推荐就绪进度：阈值收在 lib/recommend 内，这里拿到「已读 X / 需 Y」
   * 供设置页解释推荐栏何时出现；计数达阈值即停，开销有界。
   */
  const recommendReadiness = useMemo(
    () => recommendationReadiness({ readIds, laterArticles: later }, recommendScope),
    [readIds, later, recommendScope],
  )
  /** 推荐分类是否亮起：设置开关开启且预设内阅读达标，二者缺一不亮 */
  const recommendEnabled = prefs.recommendEnabled !== false
  const recommendReady = recommendEnabled && recommendReadiness.ready

  /** 首页轨道：推荐亮起时插到最前；默认选中与回退永远落在第一个普通分类 */
  const categories = useMemo(
    () =>
      withFavoriteCategory(
        withRecommendCategory(regularCategories, recommendReady),
        prefs.favoriteSourceIds,
      ),
    [regularCategories, recommendReady, prefs.favoriteSourceIds],
  )

  // 当前分类失效（被隐藏 / 推荐熄灭 / 首次进入不可见）时退回第一个普通分类，绝不自动落到推荐
  useEffect(() => {
    if (!categories.length) return
    if (!categories.some((category) => category.id === categoryId)) {
      setCategoryId(defaultFeedCategoryId(categories))
      setCategoryFilterSourceId(null)
    }
  }, [categories, categoryId])

  // 切换预设后回到新预设的第一个普通分类：推荐池随预设而变，不静默延续推荐 Tab
  const activePresetId = presets.state.activePresetId
  const activePresetFirstCategoryId = useMemo(() => {
    const active = presets.activePreset
    if (!active) return defaultFeedCategoryId(regularCategories)
    return defaultFeedCategoryId(visibleCategories(applySnapshotToPrefs(prefs, active.snapshot)))
  }, [prefs, presets.activePreset, regularCategories])
  const prevPresetIdRef = useRef(activePresetId)
  useLayoutEffect(() => {
    if (prevPresetIdRef.current === activePresetId) return
    prevPresetIdRef.current = activePresetId
    setCategoryId(activePresetFirstCategoryId)
    setCategoryFilterSourceId(null)
  }, [activePresetFirstCategoryId, activePresetId])

  const categorySourceIds = useMemo(
    () => sourceIdsForCategoryWithPrefs(categoryId, prefs, enabledIds),
    [categoryId, prefs, enabledIds],
  )

  const availableCategorySources = useMemo(
    () =>
      categorySourceIds
        .map((id) => allRegisteredSources(prefs).find((source) => source.id === id))
        .filter((s): s is NonNullable<ReturnType<typeof findSource>> => Boolean(s)),
    [categorySourceIds, prefs],
  )

  // 若切换分类导致已选信源不在新分类中，自动重置回全部
  useEffect(() => {
    if (categoryFilterSourceId && !categorySourceIds.includes(categoryFilterSourceId)) {
      setCategoryFilterSourceId(null)
    }
  }, [categoryFilterSourceId, categorySourceIds])

  /**
   * 只抓当前分类（或单源聚焦）已开启的源。
   * 综合 Tab 的 categorySourceIds 本身就是频道启用列表；
   * 其它分类以分类信源设置为准，不再并入全部综合源。
   */
  const fetchIds = useMemo(() => {
    const ids = new Set(categorySourceIds)
    if (focusSourceId) ids.add(focusSourceId)
    return [...ids]
  }, [categorySourceIds, focusSourceId])

  /** 自动网络作用域与展示成员关系分离：暂停源仍从缓存展示，但不会后台抓取。 */
  const automaticFetchIds = useMemo(
    () => automaticSourceIds(fetchIds, prefs),
    [fetchIds, prefs],
  )

  /**
   * 下拉刷新 / 加载更多 / 进度提示：与当前列表可见范围一致。
   * 选中单个信源时只更新该源；选「全部」时更新分类下全部开启源；聚焦源页只更新该源。
   */
  const listScopeIds = useMemo(() => {
    if (focusSourceId) return [focusSourceId]
    if (categoryFilterSourceId) return [categoryFilterSourceId]
    return categorySourceIds
  }, [focusSourceId, categoryFilterSourceId, categorySourceIds])

  const openSourceFeed = useCallback(
    (sourceId: string, returnTo: SettingsRoute | null = null) => {
      setFocusReturnRoute(returnTo)
      setSettingsRoute(null)
      setFocusSourceId(sourceId)
    },
    [setSettingsRoute],
  )

  const closeSourceFeed = useCallback(() => {
    setFocusSourceId(null)
    if (focusReturnRoute) {
      setSettingsRoute(focusReturnRoute)
      setFocusReturnRoute(null)
    }
  }, [focusReturnRoute, setSettingsRoute])

  const closeReader = useCallback(() => {
    readerEntranceSeq.current += 1
    setReaderShellOnly(false)
    setReading(null)
    clearShareLocation()
    window.requestAnimationFrame(() => {
      recoverAppScrollAfterNavigation()
    })
  }, [])

  const dismissDeepLinkError = useCallback(() => {
    setDeepLinkError(false)
    clearShareLocation()
  }, [])

  const restoreReaderFromSettings = useCallback(() => {
    if (!readerReturnArticle) return
    setSettingsRoute(null)
    if (readerReturnSiteId) {
      saveActiveSiteId(readerReturnSiteId)
      setActiveSiteId(readerReturnSiteId)
    }
    setReading(readerReturnArticle)
    setReaderReturnArticle(null)
    setReaderReturnSiteId(null)
  }, [readerReturnArticle, readerReturnSiteId, setSettingsRoute])

  useNativeBackSubscription(Capacitor.isNativePlatform() ? attachNativeBack : null, () => {
    if (dismissTopHardwareBackLayer()) {
      return
    }
    if (schemeOnboardingCloserRef.current?.()) {
      return
    }
    if (stopProductTourIfActive()) {
      return
    }
    if (eggOpen) {
      setEggOpen(false)
      return
    }
    if (reading && readerOverlayCloserRef.current?.()) {
      return
    }
    if (reading) {
      closeReader()
      return
    }
    if (activeSiteId) {
      if (siteBackHandlerRef.current?.()) return
      leaveActiveSite()
      return
    }
    if (settingsRoute) {
      if (readerReturnArticle && settingsRoute.name === 'translation') {
        restoreReaderFromSettings()
        return
      }
      setSettingsRoute(settingsBackRoute(settingsRoute))
      return
    }
    if (readerReturnArticle) {
      restoreReaderFromSettings()
      return
    }
    if (focusSourceId) {
      closeSourceFeed()
      return
    }
    if (tab === 'books') {
      leaveBooks()
      return
    }
    if (tab !== 'today') {
      setTab('today')
      return
    }
    // Keep the root Activity, Capacitor bridge and WebView alive when leaving
    // the home screen. Android may reclaim the process later as usual.
    void CapacitorApp.minimizeApp()
  })

  const {
    articles: fetchedArticles,
    statuses,
    refreshing,
    refreshProgress,
    loadingMore,
    lastUpdated,
    offline,
    paginationState,
    refresh,
    loadMore,
    updateArticlePreview,
  } = useFeeds(fetchIds, notifyCacheChange, prefs.customSources, activePresetId, automaticFetchIds)

  const prestore = usePrestore({
    prefs,
    enabledIds,
    presetId: presets.state.activePresetId,
    // 首页刷新、加载历史和主动阅读优先，自动预存不与前台关键路径争抢网络/CPU。
    suspend: refreshing || loadingMore || Boolean(reading) || tab === 'books',
  })
  const updatePrestorePreview = prestore.updateArticlePreview
  const handleBodyCacheChange = useCallback((article?: Article) => {
    if (article) {
      updateArticlePreview(article)
      updatePrestorePreview(article)
      updateWatchArticlePreview(article)
    }
    notifyCacheChange()
  }, [notifyCacheChange, updateArticlePreview, updatePrestorePreview])

  // 预存清单自身携带文章元数据，离线时无需依赖 localStorage 列表缓存。
  // 当前在线/列表缓存版本覆盖同 ID 的旧元数据，随后统一按发布时间排序。
  const availableArticles = useMemo(() => {
    const byId = new Map(prestore.snapshot.articles.map((article) => [article.id, article]))
    fetchedArticles.forEach((article) => {
      const image = article.image || byId.get(article.id)?.image
      byId.set(article.id, image && !article.image ? { ...article, image } : article)
    })
    return sortArticles([...byId.values()])
  }, [fetchedArticles, prestore.snapshot.articles])

  /**
   * 推荐栏内的刷新（下拉或顶栏按钮）即「重算推荐」：除了拉新候选，
   * 还基于最新已读 / 稍后读信号重建画像并立即重排。画像本身不落盘，
   * 每次都是即时计算，因此没有需要单独「重置」的隐藏状态。
   */
  const [recommendProfileSeq, setRecommendProfileSeq] = useState(0)
  const runRefresh = useCallback(() => {
    if (categoryId === RECOMMEND_CATEGORY_ID) {
      setRecommendProfileSeq((seq) => seq + 1)
    }
    return refresh(listScopeIds)
  }, [refresh, listScopeIds, categoryId])

  // 进入分类 / 信源集合变化时，预拉该分类已开启的源（受 autoRefreshOnCategorySwitch 开关控制）
  const bootstrapKey = automaticFetchIds.join('|')
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  const isInitialMountRef = useRef(true)
  const prevCategoryIdRef = useRef(categoryId)

  useEffect(() => {
    if (!automaticFetchIds.length) return
    const isCategoryChange = prevCategoryIdRef.current !== categoryId
    prevCategoryIdRef.current = categoryId

    if (isInitialMountRef.current) {
      isInitialMountRef.current = false
      void refreshRef.current(automaticFetchIds)
      return
    }

    if (isCategoryChange && prefs.autoRefreshOnCategorySwitch === false) {
      return
    }

    void refreshRef.current(automaticFetchIds)
  }, [automaticFetchIds, bootstrapKey, categoryId, prefs.autoRefreshOnCategorySwitch])

  const categorySourceSet = useMemo(() => new Set(categorySourceIds), [categorySourceIds])
  const articles = useMemo(
    () => availableArticles.filter((item) => categorySourceSet.has(item.sourceId)),
    [availableArticles, categorySourceSet],
  )

  const availableArticlesRef = useRef(availableArticles)
  availableArticlesRef.current = availableArticles

  /**
   * 本地推荐画像：进入「推荐」分类时从本机信号（已读 id × 各池元数据 join、
   * 稍后读、正文缓存阅读历史）构建一次，并裁剪到当前预设的候选池——
   * 各预设画像互不串味。停留期间的下拉刷新 / 顶栏刷新经 recommendProfileSeq
   * 触发重建（重算推荐），单次已读不重算（避免读完返回列表跳动）。
   * 信号全部经 ref 读取，避免每次已读变化都重排。
   */
  const recommendProfile = useMemo(() => {
    if (categoryId !== RECOMMEND_CATEGORY_ID) return null
    void recommendProfileSeq
    const laterNow = laterRef.current
    const historyArticles = listCachedArticles(60).map((entry) => entry.article)
    return buildReadingProfile(
      scopeSignalsToSources(
        {
          readArticles: collectReadArticles(readIdsRef.current, [
            laterNow,
            historyArticles,
            availableArticlesRef.current,
          ]),
          laterArticles: laterNow,
        },
        recommendScope,
      ),
    )
  }, [categoryId, recommendScope, recommendProfileSeq, laterRef])

  /** 推荐结果：排除已读与稍后读（稍后读有专页），冷启动退化为按时间 */
  const recommendedArticles = useMemo(() => {
    if (!recommendProfile) return null
    const excludeIds = new Set(readIdsRef.current)
    for (const item of laterRef.current) excludeIds.add(item.id)
    return rankRecommendations(articles, recommendProfile, { excludeIds })
  }, [articles, recommendProfile, laterRef])

  /** 单源筛选时保持数组引用稳定：每次渲染现算会让列表翻译等依赖 articles 的 effect 反复中止重启 */
  const displayedArticles = useMemo(() => {
    const base = recommendedArticles ?? articles
    return categoryFilterSourceId
      ? base.filter((item) => item.sourceId === categoryFilterSourceId)
      : base
  }, [articles, recommendedArticles, categoryFilterSourceId])

  const articlesForCategory = useCallback(
    (id: CategoryId) => {
      const ids = new Set(sourceIdsForCategoryWithPrefs(id, prefs, enabledIds))
      return availableArticles.filter((item) => ids.has(item.sourceId))
    },
    [availableArticles, prefs, enabledIds],
  )

  const handleCategoryChange = useCallback((newId: CategoryId) => {
    setCategoryId(newId)
    setCategoryFilterSourceId(null)
  }, [])

  const handleToggleFavoriteSource = useCallback(
    (sourceId: string) => update((prev) => toggleFavoriteSource(prev, sourceId)),
    [update],
  )

  const handleRemoveCategorySource = useCallback(
    (sourceId: string) => {
      if (categoryId === FAVORITES_CATEGORY_ID || categoryId === RECOMMEND_CATEGORY_ID) return
      if (categoryId === FOLLOWS_ENABLED_SOURCES) {
        setEnabledIds((prev) => prev.filter((id) => id !== sourceId))
      } else {
        update((prev) => removeCategorySource(prev, categoryId, sourceId))
      }
      setCategoryFilterSourceId((prev) => (prev === sourceId ? null : prev))
    },
    [categoryId, update],
  )

  const handleMoveSourceToCategory = useCallback(
    (sourceId: string, targetCategoryId: CategoryId) => {
      if (categoryId === FAVORITES_CATEGORY_ID || categoryId === RECOMMEND_CATEGORY_ID) return
      if (categoryId === FOLLOWS_ENABLED_SOURCES) {
        // Moving out of 综合 means removing the source from the enabled-channel
        // aggregate and assigning it to the chosen ordinary category.
        update((prev) => addSourcesToCategory(prev, [sourceId], targetCategoryId))
        setEnabledIds((prev) => prev.filter((id) => id !== sourceId))
      } else {
        update((prev) => moveSourceBetweenCategories(prev, sourceId, categoryId, targetCategoryId))
      }
      setCategoryFilterSourceId((prev) => (prev === sourceId ? null : prev))
    },
    [categoryId, update],
  )

  const handleRemoveCategory = useCallback(
    (id: CategoryId) => update((prev) => toggleCategoryVisible(prev, id)),
    [update],
  )

  const handleMoveCategory = useCallback(
    (id: CategoryId, direction: -1 | 1) => update((prev) => moveCategory(prev, id, direction)),
    [update],
  )

  const handleRenameCategory = useCallback(
    (id: CategoryId, name: string) => {
      update((prev) => renameCategory(prev, id, name))
    },
    [update],
  )

  const handleRenameSource = useCallback(
    (id: string, name: string) => update((prev) => renameSource(prev, id, name)),
    [update],
  )

  const laterIds = useMemo(() => new Set(later.map((item) => item.id)), [later])
  const initialBodyPinsReconciledRef = useRef(false)

  useEffect(() => saveEnabledSources(enabledIds), [enabledIds])
  useEffect(() => saveIdSet('read', readIds, initialRead), [readIds, initialRead])

  useEffect(() => {
    laterRef.current = later
    if (!startupReady || !laterReadable) return
    const controller = new AbortController()
    // Reconciliation parses every cached body. Preserve offline pin repair and
    // prefetch, but let the initial usable surface display before this scan.
    const maintainBodies = () => {
      if (controller.signal.aborted || laterRef.current !== later || !isLaterCurrent()) return
      const pinnedIds = new Set(later.map((item) => item.id))
      syncBodyPins(pinnedIds, laterComplete)
      initialBodyPinsReconciledRef.current = true

      later.forEach((article) => {
        if ((!laterComplete && (!article.sourceId || !article.originUrl)) || article.contentType === 'video' || hasCachedBody(article.id)) return
        if (findSource(article.sourceId, prefs.customSources)?.paused) return
        prefetchBody({
          article,
          signal: controller.signal,
          shouldPin: () => isLaterCurrent() && laterRef.current.some((item) => item.id === article.id),
          onCacheChange: handleBodyCacheChange,
          extraSources: prefs.customSources,
        })
      })
      notifyCacheChange()
    }
    // Only the startup scan waits for idle. Later saves keep their existing
    // post-commit prefetch timing, with cached bodies already pinned by the action.
    let cancelMaintenance: (() => void) | undefined
    if (initialBodyPinsReconciledRef.current) maintainBodies()
    else cancelMaintenance = scheduleIdleWork(maintainBodies)
    return () => {
      cancelMaintenance?.()
      controller.abort()
    }
  }, [later, laterRef, laterComplete, laterReadable, isLaterCurrent, notifyCacheChange, handleBodyCacheChange, prefs.customSources, startupReady])

  const customSourcesRef = useRef(prefs.customSources)
  customSourcesRef.current = prefs.customSources

  const openArticle = useCallback((article: Article) => {
    // React can show the reader on this tap without first parsing watch state
    // and serializing up to 500 reading-history entries on the JS main thread.
    setReaderReturnArticle(null)
    const fromFeed = readingRef.current === null
    const sequence = ++readerEntranceSeq.current
    // The full ReaderScreen initializes media, translation and article hooks.
    // Render the inexpensive title shell in the first click commit; mount those
    // heavy hooks only after the browser has painted that immediate feedback.
    setReaderShellOnly(fromFeed)
    setReading(article)
    if (fromFeed) {
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          if (readerEntranceSeq.current === sequence) startTransition(() => setReaderShellOnly(false))
        }, 0)
      })
    }
    // Marking an item as read changes every feed row's props and invalidates
    // recommendation readiness. On Android 9 this used to share the same React
    // commit as navigation through a 150+ item feed, delaying the reader shell.
    // Keep history/read indicators accurate, but update them only after the
    // requested reader surface has had a chance to paint.
    const historyOrigin = findSource(article.sourceId, customSourcesRef.current)?.kind === 'web-catalog' ? 'cms' : 'feed'
    scheduleAfterPaint(() => {
      setReadIds((prev) => prev.has(article.id) ? prev : new Set(prev).add(article.id))
      markWatchArticleRead(article)
      setReadingHistory(recordArticleRead(article, historyOrigin))
    })
  }, [])

  /**
   * App 唤起深链：Android 的 https App Links 与 `newsnook://` 自定义 scheme
   * 都经 Capacitor 的 launchUrl（冷启动）/ appUrlOpen（运行中）送进来，
   * 与 Web 冷启动共用同一套 token 解码，直接进阅读器。
   * 同时支持被注册为系统浏览器后，外部应用唤起通用 http/https 链接直接进入内置浏览器。
   * 防抖：短时间（1500ms 内）相同的 URL 不重复响应，避免冷启动时 launchUrl 与 appUrlOpen 双重触发。
   */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return

    let disposed = false
    let removeListener: (() => Promise<void>) | undefined
    let lastHandledUrl = ''
    let lastHandledAt = 0

    const openFromUrl = (url: string) => {
      const trimmed = url?.trim()
      if (!trimmed) return
      const now = Date.now()
      if (trimmed === lastHandledUrl && now - lastHandledAt < 1500) return
      lastHandledUrl = trimmed
      lastHandledAt = now

      // The test notification is an inbox shortcut, not an artificial article.
      if (trimmed === 'newsnook://watch/inbox') {
        muteWatchBannersForNotificationOpen()
        leaveActiveSite()
        setTab('me')
        setSettingsRoute({ name: 'source-watch' })
        // When the watch screen is already mounted on its Settings tab, navigate
        // within that screen instead of merely redisplaying the current route.
        window.dispatchEvent(new Event('newsnook:source-watch-open-inbox'))
        return
      }

      // Local source-watch notification opens the exact article without switching presets.
      if (trimmed.startsWith('newsnook://watch?')) {
        muteWatchBannersForNotificationOpen()
        const params = new URLSearchParams(trimmed.slice('newsnook://watch?'.length))
        const sourceId = params.get('source') || ''
        const url = params.get('url') || ''
        const title = params.get('title') || ''
        if (sourceId && title && /^https?:\/\//i.test(url)) {
          const source = findSource(sourceId, customSourcesRef.current)
          const article: Article = { id: sourceId + ':' + url, sourceId, sourceName: source?.name || sourceId,
            sourceLabel: source?.label || sourceId, sourceGroup: source?.group || 'custom',
            title, summary: '', originUrl: url, publishedAt: Date.now(), hasRealDate: false }
          openArticle(article)
          // The notification may have opened a cold app before native pending
          // events were hydrated into the WebView inbox. Reconcile, then mark read.
          void importNativeWatchEvents([...SOURCES, ...(customSourcesRef.current ?? [])])
            .then(() => { markWatchArticleRead(article) }).catch(() => {})
        }
        return
      }

      // 1. 同步通知点开后落到「账户与同步」，不是分享深链
      if (syncRouteFromAppUrl(trimmed)) {
        openAccountSync()
        return
      }

      // 2. 站内文章分享短链（news.aizeek.com/a/<token> 或 newsnook://a/<token>）
      const token = shareTokenFromAppUrl(trimmed)
      if (token) {
        const payload = decodeShareToken(token)
        if (!payload) {
          log.app.warn('app deep link rejected: token corrupted or truncated')
          setDeepLinkError(true)
          return
        }
        log.app.info('app deep link opened', payload.sourceId)
        openArticle(articleFromSharePayload(payload, customSourcesRef.current))
        return
      }

      // 3. 作为 Android 系统浏览器唤起的外部通用网页链接
      if (/^https?:\/\//i.test(trimmed)) {
        log.app.info('external web url opened in browser workspace', trimmed)
        openBrowserWithUrl(trimmed)
        return
      }
    }

    void CapacitorApp.getLaunchUrl()
      .then((launch) => {
        if (!disposed && launch?.url) openFromUrl(launch.url)
      })
      .catch(() => {})
      .finally(() => { if (!disposed) setLaunchUrlReady(true) })

    void CapacitorApp.addListener('appUrlOpen', (event) => {
      if (!disposed) openFromUrl(event.url)
    }).then((handle) => {
      if (disposed) {
        void handle.remove()
        return
      }
      removeListener = () => handle.remove()
    })

    return () => {
      disposed = true
      if (removeListener) void removeListener()
    }
  }, [openAccountSync, openArticle, leaveActiveSite, setSettingsRoute])

  /**
   * 「在 App 中打开」引导条：网页版打开分享深链、且是 Android 浏览器时才给。
   * 链接由 lib/appDeepLink 按浏览器选 intent:// 或 newsnook://，
   * 未安装 App 时点击无事发生，网页阅读不受影响。
   */
  const [openInAppDismissed, setOpenInAppDismissed] = useState(false)
  const openInAppUrl = useMemo(() => {
    if (!sharedEntry?.payload) return null
    if (Capacitor.isNativePlatform()) return null
    if (typeof navigator === 'undefined' || !isAndroidBrowser(navigator.userAgent)) return null
    return preferredOpenInAppUrl(sharedEntry.token, navigator.userAgent)
  }, [sharedEntry])
  const showOpenInAppBanner = Boolean(
    openInAppUrl &&
      !openInAppDismissed &&
      reading &&
      sharedEntry?.payload &&
      reading.originUrl === sharedEntry.payload.originUrl,
  )
  const showSchemeOnboarding = shouldShowSchemeOnboarding({
    seen: schemeOnboardingSeen,
    tab,
    reading: Boolean(reading),
    settingsOpen: Boolean(settingsRoute),
    sourceFocused: Boolean(focusSourceId),
    eggOpen,
    deepLinkError,
  })
  // A first-use style choice is already usable. A returning feed must first
  // restore its local offline snapshot; network refresh never blocks readiness.
  // Covered lazy pages do not delay the selected browser, reader or onboarding.
  const mainSurfaceVisible = !showSchemeOnboarding && !reading && !browserOpen
  const ordinaryAndroidHome = Capacitor.getPlatform() === 'android' && mainSurfaceVisible && tab === 'today' && !activeSiteId && !settingsRoute
  useEffect(() => {
    if (wikiReady || (supportsDrawNotification() && ordinaryAndroidHome && !backgroundReady)) return
    // Do not make its import part of React's cold-start critical path.
    let secondFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setWikiReady(true))
    })
    return () => {
      cancelAnimationFrame(firstFrame)
      if (secondFrame) cancelAnimationFrame(secondFrame)
    }
  }, [ordinaryAndroidHome, backgroundReady, wikiReady])

  useStartupBlocker(
    mainSurfaceVisible && !activeSiteId && !settingsRoute &&
    tab === 'today' && !prestore.restored,
  )
  /**
   * 同步介绍只在功能引导之后、首页无遮挡时露一次面，且只对未登录用户。
   * 它是可选加分项，不参与 driver.js 的引导流程，两个按钮都会记下「看过」。
   */
  const showSyncOnboarding =
    !syncOnboardingSeen &&
    schemeOnboardingSeen &&
    account.status === 'anonymous' &&
    hasSeenProductTour() &&
    tab === 'today' &&
    !reading &&
    !settingsRoute &&
    !focusSourceId &&
    !eggOpen &&
    !deepLinkError

  const toggleSource = useCallback((id: string) => {
    setEnabledIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }, [])

  const focusSource = focusSourceId ? findSource(focusSourceId, prefs.customSources) : undefined
  const focusArticles = useMemo(
    () =>
      focusSource
        ? availableArticles.filter((item) => item.sourceId === focusSource.id)
        : [],
    [availableArticles, focusSource],
  )

  const activeCategory = categories.find((item) => item.id === categoryId)

  const presetSwitcherItems = useMemo(() => {
    const activeId = presets.state.activePresetId
    return [
      ...presets.builtins.map((preset) => ({
        id: preset.id,
        name: preset.name,
        description: preset.description,
        builtin: true,
        active: !activeSiteId && preset.id === activeId,
      })),
      ...presets.state.userPresets.map((preset) => ({
        id: preset.id,
        name: preset.name,
        description: preset.description,
        builtin: false,
        active: !activeSiteId && preset.id === activeId,
      })),
    ]
  }, [activeSiteId, presets.builtins, presets.state])

  const [cmsStarterIds, setCmsStarter] = useCmsStarterSelection()
  const { sources: cmsSources, starters: cmsStarters } = useMemo(
    () => buildCmsShelf(prefs.customSources ?? [], cmsStarterIds),
    [prefs.customSources, cmsStarterIds],
  )
  const frameworkSiteCount = cmsSources.length
  const [selectedCmsId, setSelectedCmsId] = useState<string | null>(null)

  const siteSwitcherItems = useMemo(
    () => Capacitor.isNativePlatform()
      ? SITES.map((site) => ({
          id: site.id,
          name: site.name,
          description: site.description,
          active: site.id === activeSiteId,
        }))
      : [],
    [activeSiteId],
  )

  const presetSwitcherConfig = useMemo(() => ({
    activeName: findSite(activeSiteId)?.name
      ?? (tab === 'sites'
        ? (formatSiteBrandName(cmsSources.find((source) => source.id === selectedCmsId))
          || 'CMS 站点')
        : null)
      ?? presets.activePreset?.name ?? '场景预设',
    items: presetSwitcherItems,
    onRenamePreset: presets.rename,
    onMovePreset: presets.move,
    onRenameCms: handleRenameSource,
    onMoveCms: (id: string, direction: -1 | 1) => update((prev) => moveCmsSource(prev, id, direction)),
    onSelect: (id: string) => {
      if (activeSiteId) leaveActiveSite()
      if (id !== presets.state.activePresetId) presets.applyPreset(id)
      // 从独立 CMS 站点切回资讯布局时，必须真的返回首页而非只改预设状态。
      setSelectedCmsId(null)
      setSettingsRoute(null)
      setTab('today')
    },
    onOpenBrowser: Capacitor.getPlatform() === 'android'
      ? (url?: string) => { openBrowserWithUrl(url) }
      : undefined,
    onManage: () => {
      if (activeSiteId) leaveActiveSite()
      setSettingsRoute({ name: 'presets' })
    },
    onOpenSettings: () => {
      if (activeSiteId) leaveActiveSite()
      setFocusSourceId(null)
      setFocusReturnRoute(null)
      setSettingsRoute(null)
      setTab('me')
    },
    siteItems: siteSwitcherItems,
    onSelectSite: (id: string) => {
      const site = findSite(id)
      if (!site) return
      setSettingsRoute(null)
      setFocusSourceId(null)
      setFocusReturnRoute(null)
      saveActiveSiteId(site.id)
      setActiveSiteId(site.id)
    },
    onSites: frameworkSiteCount > 0 ? () => {
      if (activeSiteId) leaveActiveSite()
      setSettingsRoute(null)
      setSelectedCmsId(null)
      setTab('sites')
    } : undefined,
    cmsActive: tab === 'sites',
    activeCmsId: tab === 'sites' ? selectedCmsId : null,
    cmsStarters,
    onToggleCmsStarter: (id: string, enabled: boolean) => {
      const saved = setCmsStarter(id, enabled)
      if (saved && !enabled && selectedCmsId === id) setSelectedCmsId(null)
      return saved
    },
    cmsSites: cmsSources.map((source) => ({
      id: source.id,
      // A source label is a short category tag (often auto-cut to 8 characters),
      // not the site title. Preserve the full name and its domain suffix.
      name: formatSiteDisplayName({ name: source.name, url: source.url }),
      description: getSiteCleanDomain(source.url),
      framework: source.frameworkHint?.framework ?? source.catalogProfile?.engine,
      url: source.url,
      managed: !source.workspaceOnly,
    })),
    onSelectCms: (id: string) => {
      if (!cmsSources.some((source) => source.id === id)) return
      if (activeSiteId) leaveActiveSite()
      setSettingsRoute(null)
      setSelectedCmsId(id)
      setTab('sites')
    },
    onAddCms: () => {
      if (activeSiteId) leaveActiveSite()
      setTab('me')
      setSettingsRoute({ name: 'custom-sources', intent: 'add-cms' })
    },
  }), [activeSiteId, cmsSources, cmsStarters, frameworkSiteCount, handleRenameSource, leaveActiveSite, presetSwitcherItems, presets, selectedCmsId, setCmsStarter, setSettingsRoute, siteSwitcherItems, tab, update])

  const cachedHistory = useMemo(
    () => readingHistory.filter((entry): entry is Extract<ReadingHistoryEntry, { kind: 'article' }> => entry.kind === 'article').map((entry) => entry.article),
    [readingHistory],
  )

  const openHistoryEntry = useCallback((entry: ReadingHistoryEntry) => {
    if (entry.kind === 'article') {
      openArticle(entry.article)
      return
    }
    setSettingsRoute(null)
    setTab('today')
    if (entry.kind === 'linuxdo') {
      setHistoryZhihuTarget(null)
      setHistoryLinuxDoTarget({ id: entry.topicId, slug: entry.slug, title: entry.title, postsCount: 1,
        replyCount: 0, views: 0, likeCount: 0, createdAt: '', lastPostedAt: '', tags: [], posters: [] })
      saveActiveSiteId('linuxdo')
      setActiveSiteId('linuxdo')
    } else {
      setHistoryLinuxDoTarget(null)
      setHistoryZhihuTarget(entry.ref)
      saveActiveSiteId('zhihu')
      setActiveSiteId('zhihu')
    }
  }, [openArticle, setSettingsRoute])

  const customSourcesSummary = useMemo(() => {
    const count = prefs.customSources?.length ?? 0
    return count
      ? `${count} 个自建订阅源 · 支持 OPML 导入与导出`
      : '添加 RSS/Atom 订阅源 · OPML 导入与导出'
  }, [prefs.customSources])

  // 缓存模块显式刷新快照，避免返回设置页后显示旧统计。
  const storageSummary = useMemo(() => {
    if (tab !== 'me') return ''
    const bytes = cacheSnapshot.bodies.bytes + cacheSnapshot.lists.bytes + prestore.snapshot.stats.bytes
    const size =
      bytes === 0
        ? '0 KB'
        : bytes < 1024 * 1024
        ? `${Math.max(1, Math.round(bytes / 1024))} KB`
        : `${(bytes / 1024 / 1024).toFixed(1)} MB`
    return `${prestore.snapshot.stats.articleCount} 篇预存 · ${cacheSnapshot.bodies.count} 篇阅读缓存 · 占用 ${size}`
  }, [cacheSnapshot, prestore.snapshot.stats.articleCount, prestore.snapshot.stats.bytes, tab])

  const typographySummary = useMemo(() => {
    const family = FONT_FAMILY_OPTIONS.find((item) => item.id === prefs.typography.fontFamily)
    const scale = FONT_SCALE_OPTIONS.find((item) => item.value === prefs.typography.fontScale)
    const indent = prefs.typography.firstLineIndent ? ' · 首行缩进' : ''
    return `${family?.label ?? '黑体'} · 字号${scale?.label ?? '自定义'} · 行高 ${prefs.typography.lineHeight}${indent}`
  }, [prefs.typography])

  const appearanceSummary = useMemo(() => {
    const mode = THEME_MODES.find((item) => item.id === prefs.theme)
    const scheme = THEME_SCHEMES.find((item) => item.id === prefs.scheme)
    const current = resolvedTheme === 'dark' ? '夜读深色' : '昼读浅色'
    const themeSummary =
      prefs.theme === 'system'
        ? `跟随系统 · 当前${current}`
        : `${mode?.label ?? '夜读'} · ${mode?.caption ?? ''}`
    const layoutSummary = prefs.homeFeedLayout === 'cards' ? '双栏卡片' : '经典列表'
    return `${scheme?.label ?? '墨问'} · ${themeSummary} · ${layoutSummary}`
  }, [prefs.homeFeedLayout, prefs.scheme, prefs.theme, resolvedTheme])

  const translationSummary = useMemo(
    () =>
      `${translationProviderLabel(prefs.translation.provider)} · ${translationDisplayModeLabel(prefs.translation.displayMode)} · ${translationLanguageLabel(prefs.translation.sourceLanguage)} → ${translationLanguageLabel(prefs.translation.targetLanguage)}`,
    [prefs.translation],
  )

  const aiSummary = useMemo(() => {
    const { providers, translation, speedRead } = prefs.translation.ai
    const translationModel = translation.model.trim() || '未选模型'
    const speedReadModel = speedRead.model.trim() || '未选模型'
    const ttsCount = providers.filter((provider) => provider.capabilities.tts).length
    return `${providers.length} 个提供商 · 翻译 ${translationModel} · 速读 ${speedReadModel} · TTS ${ttsCount}`
  }, [prefs.translation.ai])

  const readAloudSummary = useMemo(
    () =>
      `${readAloudEngineLabel(prefs.readAloud.engine)} · ${prefs.readAloud.rate.toFixed(2)}× · ${
        prefs.readAloud.autoContinue ? '连续朗读' : '单段'
      }`,
    [prefs.readAloud],
  )

  const proxySummary = useMemo(() => {
    const mode = proxyModeLabel(prefs.proxy.mode)
    if (prefs.proxy.mode === 'off') return '未启用'
    return `${mode} · ${prefs.proxy.proxyUrl ? '已配置' : '未填写地址'}`
  }, [prefs.proxy])

  const renderSettings = () => {
    if (!settingsRoute) return null

    if (settingsRoute.name === 'typography') {
      return (
        <TypographyScreen
          prefs={prefs}
          onChange={(patch: Partial<TypographyPrefs>) =>
            update((prev) => updateTypography(prev, patch))
          }
          onReset={() => update(resetTypography)}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'appearance') {
      return (
        <AppearanceScreen
          theme={prefs.theme}
          resolved={resolvedTheme}
          scheme={prefs.scheme}
          customScheme={prefs.customScheme}
          homeFeedLayout={prefs.homeFeedLayout}
          einkMode={Boolean(prefs.einkMode)}
          onChange={(theme) => update((prev) => setThemeMode(prev, theme))}
          onSchemeChange={(scheme) => update((prev) => selectThemeScheme(prev, scheme))}
          onEditCustomScheme={() => setSettingsRoute({ name: 'custom-scheme' })}
          onHomeFeedLayoutChange={(layout) => update((prev) => setHomeFeedLayout(prev, layout))}
          onEinkModeChange={(enabled) => update((prev) => setEinkMode(prev, enabled))}
          sidebarMode={Boolean(prefs.sidebarMode)}
          onSidebarModeChange={(enabled) => update((prev) => setSidebarMode(prev, enabled))}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'custom-scheme') {
      return (
        <CustomSchemeScreen
          customScheme={prefs.customScheme ?? schemeSeedColors('ink')}
          resolved={resolvedTheme}
          onChange={(mode, colors) => update((prev) => setCustomSchemeColors(prev, mode, colors))}
          onBack={() => setSettingsRoute({ name: 'appearance' })}
        />
      )
    }

    if (settingsRoute.name === 'storage') {
      return (
        <StorageScreen
          laterCount={later.length}
          usage={{ bodies: cacheSnapshot.bodies, lists: cacheSnapshot.lists }}
          prestore={{
            enabled: prefs.prestore.enabled,
            perSourceLimit: prefs.prestore.perSourceLimit,
            sourceCount: prestore.sourceCount,
            presetName: presets.activePreset?.name ?? '当前预设',
            stats: prestore.snapshot.stats,
            syncing: prestore.syncing,
            progress: prestore.progress,
            error: prestore.error,
            onEnabledChange: (enabled) =>
              update((prev) => setPrestoreEnabled(prev, enabled)),
            onPerSourceLimitChange: (limit) =>
              update((prev) => setPrestorePerSourceLimit(prev, limit)),
            onSync: prestore.syncNow,
            onClear: prestore.clear,
          }}
          onCacheChange={notifyCacheChange}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'translation') {
      return (
        <TranslationScreen
          prefs={prefs.translation}
          onChange={(translation) => update((prev) => ({ ...prev, translation }))}
          onBack={() => {
            if (readerReturnArticle) {
              restoreReaderFromSettings()
            } else {
              setSettingsRoute(null)
            }
          }}
          onOpenAiSettings={() => setSettingsRoute({ name: 'ai', returnTo: 'translation' })}
        />
      )
    }

    if (settingsRoute.name === 'read-aloud') {
      return (
        <ReadAloudScreen
          prefs={prefs.readAloud}
          ai={prefs.translation.ai}
          onChange={(readAloud) => update((prev) => ({ ...prev, readAloud }))}
          onBack={() => setSettingsRoute(null)}
          onOpenAiSettings={() => setSettingsRoute({ name: 'ai', returnTo: 'read-aloud' })}
        />
      )
    }

    if (settingsRoute.name === 'ai') {
      return (
        <AiSettingsScreen
          prefs={prefs.translation}
          onChange={(translation) => update((prev) => ({ ...prev, translation }))}
          onBack={() => setSettingsRoute(settingsBackRoute(settingsRoute))}
        />
      )
    }

    if (settingsRoute.name === 'proxy') {
      return (
        <ProxyScreen
          prefs={prefs.proxy}
          wifiOnlyAutoLoadMedia={Boolean(prefs.wifiOnlyAutoLoadMedia)}
          articleImageMode={prefs.articleImageMode}
          onArticleImageModeChange={(mode) => update((prev) => setArticleImageMode(prev, mode))}
          onChange={(proxy) => update((prev) => ({ ...prev, proxy }))}
          onWifiOnlyAutoLoadMediaChange={(enabled) =>
            update((prev) => setWifiOnlyAutoLoadMedia(prev, enabled))
          }
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'source-watch') {
      return <SourceWatchScreen
        sources={allRegisteredSources(prefs)}
        homeFeedLayout={prefs.homeFeedLayout}
        readIds={readIds}
        savedIds={laterIds}
        prestoredIds={prestore.articleIds}
        translationPrefs={prefs.translation}
        onBack={() => setSettingsRoute(null)}
        onOpenArticle={(article) => { setSettingsRoute(null); openArticle(article) }}
      />
    }

    if (settingsRoute.name === 'presets') {
      return (
        <PresetListScreen
          state={presets.state}
          builtins={presets.builtins}
          onApply={(id) => {
            presets.applyPreset(id)
            setSettingsRoute(null)
            setTab('today')
          }}
          onEditPreset={(id) => {
            if (presets.state.activePresetId !== id) {
              presets.applyPreset(id)
            }
            setSettingsRoute({ name: 'categories', returnTo: 'presets' })
          }}
          onEditLayout={() => setSettingsRoute({ name: 'categories', returnTo: 'presets' })}
          onSaveAs={(name) => presets.saveAs(name)}
          onCreateBlank={(name) => presets.createBlank(name)}
          onRestoreFactory={(id) => presets.restoreFactory(id)}
          onRename={(id, name) => presets.rename(id, name)}
          onDelete={(id) => presets.remove(id)}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'feed-store') {
      return (
        <FeedStoreScreen
          prefs={prefs}
          currentCategoryId={categoryId}
          currentPresetId={presets.state.activePresetId}
          currentPresetName={presets.activePreset?.name ?? '当前预设'}
          enabledIds={enabledIds}
          onSubscribe={(source, targetCatId, addToMix, expectedPresetId) => {
            if (presets.state.activePresetId !== expectedPresetId) {
              return { ok: false, message: '场景预设已变化，请重新选择订阅分类。' }
            }
            let nextPrefs = addCustomSource(prefs, source, targetCatId).nextPrefs
            if (targetCatId && nextPrefs.hiddenCategoryIds.includes(targetCatId)) nextPrefs = toggleCategoryVisible(nextPrefs, targetCatId)
            const sourceId = makeCustomSourceId(source.url)
            const nextEnabled = addToMix && !enabledIds.includes(sourceId) ? [...enabledIds, sourceId] : enabledIds
            try {
              saveSubscriptionState(sanitizeForPersistence(nextPrefs), nextEnabled)
            } catch {
              return { ok: false, message: '订阅保存失败，请检查本机存储空间后重试。' }
            }
            replacePreferences(nextPrefs)
            setEnabledIds(nextEnabled)
            return { ok: true }
          }}
          onSubscribeMany={(drafts, targetCatId, addToMix, expectedPresetId) => {
            if (presets.state.activePresetId !== expectedPresetId) {
              return { ok: false, message: '场景预设已变化，请重新选择订阅分类。' }
            }
            if (!drafts.length || drafts.length > 8) return { ok: false, message: '单次最多添加 8 个频道。' }
            let nextPrefs = prefs
            const nextEnabled = [...enabledIds]
            let added = 0
            for (const draft of drafts) {
              const existing = findSubscriptionDuplicate(nextPrefs, { url: draft.url, discovery: draft.discovery })
              if (existing) continue
              const outcome = addCustomSource(nextPrefs, draft, targetCatId)
              nextPrefs = outcome.nextPrefs
              if (addToMix && !nextEnabled.includes(outcome.newSourceId)) nextEnabled.push(outcome.newSourceId)
              added++
            }
            if (!added) return { ok: false, message: '所选频道已经订阅，无需重复添加。' }
            if (targetCatId && nextPrefs.hiddenCategoryIds.includes(targetCatId)) nextPrefs = toggleCategoryVisible(nextPrefs, targetCatId)
            try {
              saveSubscriptionState(sanitizeForPersistence(nextPrefs), nextEnabled)
            } catch {
              return { ok: false, message: '订阅保存失败，请检查本机存储空间后重试。' }
            }
            replacePreferences(nextPrefs)
            setEnabledIds(nextEnabled)
            return { ok: true }
          }}
          onAddBuiltinToCategory={(sourceId, targetCatId, expectedPresetId, addToMix = false) => {
            if (presets.state.activePresetId !== expectedPresetId) {
              return { ok: false, message: '场景预设已变化，请重新选择分类。' }
            }
            const ids = sourceIdsForCategoryWithPrefs(targetCatId, prefs, enabledIds)
            let nextPrefs = targetCatId === FOLLOWS_ENABLED_SOURCES || ids.includes(sourceId) ? prefs : toggleCategorySource(prefs, targetCatId, sourceId)
            if (nextPrefs.hiddenCategoryIds.includes(targetCatId)) nextPrefs = toggleCategoryVisible(nextPrefs, targetCatId)
            const nextEnabled = (targetCatId === FOLLOWS_ENABLED_SOURCES || addToMix) && !enabledIds.includes(sourceId) ? [...enabledIds, sourceId] : enabledIds
            try { saveSubscriptionState(sanitizeForPersistence(nextPrefs), nextEnabled) } catch { return { ok: false, message: '订阅保存失败，请检查本机存储空间后重试。' } }
            replacePreferences(nextPrefs)
            setEnabledIds(nextEnabled)
            return { ok: true }
          }}
          onUpdateRssHubInstances={(instances) => update((previous) => ({ ...previous, rsshubInstances: instances }))}
          onPause={(sourceId, paused) => {
            const nextPrefs = setCustomSourcePaused(prefs, sourceId, paused)
            try { saveSubscriptionState(sanitizeForPersistence(nextPrefs), enabledIds) } catch { return { ok: false, message: '订阅保存失败，请检查本机存储空间后重试。' } }
            replacePreferences(nextPrefs)
            return { ok: true }
          }}
          onUpdateSubscription={(sourceId, url, discovery) => {
            if (!prefs.customSources?.some((source) => source.id === sourceId)) return { ok: false, message: '该订阅已被删除。' }
            const nextPrefs = replaceCustomSourceInstance(prefs, sourceId, url, discovery)
            try { saveSubscriptionState(sanitizeForPersistence(nextPrefs), enabledIds) } catch { return { ok: false, message: '订阅保存失败，请检查本机存储空间后重试。' } }
            replacePreferences(nextPrefs)
            return { ok: true }
          }}
          onDelete={(sourceId) => {
            const nextPrefs = deleteCustomSource(prefs, sourceId)
            const nextEnabled = enabledIds.filter((id) => id !== sourceId)
            const nextPresets = removeSourcesFromPresets(presets.state, [sourceId])
            try { saveSubscriptionState(sanitizeForPersistence(nextPrefs), nextEnabled, nextPresets) } catch { return { ok: false, message: '删除保存失败，请检查本机存储空间后重试。' } }
            replacePreferences(nextPrefs)
            setEnabledIds(nextEnabled)
            presets.replaceFromSync(nextPresets)
            return { ok: true }
          }}
          onOpenSource={(sourceId) => openSourceFeed(sourceId, settingsRoute)}
          onBack={() => setSettingsRoute(settingsRoute.returnTo ? { name: settingsRoute.returnTo } : null)}
        />
      )
    }

    if (settingsRoute.name === 'custom-sources') {
      return (
        <CustomSourcesScreen
          prefs={prefs}
          initialCmsAdd={settingsRoute.intent === 'add-cms'}
          onAddCustomSource={(source, targetCatId) =>
            update((prev) => addCustomSource(prev, source, targetCatId).nextPrefs)
          }
          onUpdateCustomSource={(sourceId, patch) =>
            update((prev) => updateCustomSource(prev, sourceId, patch))
          }
          onDeleteCustomSource={(sourceId) => {
            update((prev) => deleteCustomSource(prev, sourceId))
            setEnabledIds((prev) => prev.filter((id) => id !== sourceId))
            presets.removeSourceReferences(sourceId)
          }}
          onDeleteCustomSources={(sourceIds) => {
            update((prev) => deleteCustomSources(prev, sourceIds))
            const deleted = new Set(sourceIds)
            setEnabledIds((prev) => prev.filter((id) => !deleted.has(id)))
            presets.removeSourceReferences(sourceIds)
          }}
          onMoveCustomSourcesToCategory={(sourceIds, categoryId) =>
            update((prev) => moveSourcesToCategory(prev, sourceIds, categoryId))
          }
          onAddCustomSourcesToCategory={(sourceIds, categoryId) =>
            update((prev) => addSourcesToCategory(prev, sourceIds, categoryId))
          }
          onSetCustomSourcesPaused={(sourceIds, paused) =>
            update((prev) => setCustomSourcesPaused(prev, sourceIds, paused))
          }
          onBatchImport={(sources, categories) =>
            update((prev) => batchImportSourcesAndCategories(prev, sources, categories))
          }
          onOpenFeedStore={() => setSettingsRoute({ name: 'feed-store', returnTo: 'custom-sources' })}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'channels') {
      return (
        <ChannelsScreen
          allSources={allRegisteredSources(prefs)}
          enabledIds={enabledIds}
          statuses={statuses}
          onToggle={toggleSource}
          onInspect={(id) => openSourceFeed(id, settingsRoute)}
          onBack={() => setSettingsRoute(settingsBackRoute(settingsRoute))}
        />
      )
    }

    if (settingsRoute.name === 'category-sources') {
      return (
        <CategorySourcesScreen
          categoryId={settingsRoute.categoryId}
          prefs={prefs}
          onToggleSource={(id, sourceId) =>
            update((prev) => toggleCategorySource(prev, id, sourceId))
          }
          onReset={(id) => update((prev) => resetCategorySources(prev, id))}
          onBack={() => setSettingsRoute(settingsBackRoute(settingsRoute))}
        />
      )
    }

    if (settingsRoute.name === 'category-edit') {
      return (
        <CategoryEditScreen
          categoryId={settingsRoute.categoryId}
          prefs={prefs}
          onSave={(draft) => {
            if (settingsRoute.categoryId) {
              update((prev) =>
                updateCustomCategory(prev, settingsRoute.categoryId!, draft),
              )
            } else {
              update((prev) => addCustomCategory(prev, draft).nextPrefs)
            }
            setSettingsRoute(settingsBackRoute(settingsRoute))
          }}
          onDelete={(id) => {
            update((prev) => deleteCustomCategory(prev, id))
            setSettingsRoute(settingsBackRoute(settingsRoute))
          }}
          onBack={() => setSettingsRoute(settingsBackRoute(settingsRoute))}
        />
      )
    }

    if (settingsRoute.name === 'later') {
      return (
        <LaterScreen
          later={later}
          onOpen={openArticle}
          onRemoveLater={removeLater}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'history') {
      return (
        <HistoryScreen
          history={readingHistory}
          onOpen={openHistoryEntry}
          onRemove={(key) => setReadingHistory(removeReadingHistory(key))}
          onBatchRemove={(keys) => setReadingHistory(removeReadingHistories(keys))}
          onRestore={(entries) => setReadingHistory(restoreReadingHistories(entries))}
          onClear={() => setReadingHistory(clearReadingHistory())}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'local-search') {
      return (
        <LocalSearchScreen
          feedArticles={availableArticles}
          later={later}
          history={cachedHistory}
          readIds={readIds}
          laterIds={laterIds}
          onOpen={(article) => {
            setSettingsRoute(null)
            openArticle(article)
          }}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'account-sync') {
      return (
        <AccountSyncScreen
          account={account}
          sync={cloudSync}
          runtime={syncRuntime}
          onBack={() => setSettingsRoute(null)}
        />
      )
    }

    if (settingsRoute.name === 'about') {
      return (
        <AboutScreen
          onBack={() => setSettingsRoute(null)}
          resolvedTheme={resolvedTheme}
          updateSupported={appUpdate.supported}
          updateCaption={appUpdate.manualCaption}
          hasUpdate={appUpdate.hasUpdate}
          availableVersion={appUpdate.availableVersion}
          onCheckUpdate={() => void appUpdate.promptManualCheck()}
          updateTrack={appUpdate.updateTrack}
          onOpenUpdateTrack={appUpdate.onOpenTrackPicker}
          onOpenChangelog={() => setSettingsRoute({ name: 'changelog' })}
          onOpenLicenses={() => setSettingsRoute({ name: 'licenses' })}
          onReplayTour={replayProductTour}
          flavorSwitchSupported={appUpdate.supported}
          currentFlavorLabel={appUpdate.currentFlavor === 'local' ? '离线翻译版' : '云端版'}
          flavorSwitchCaption={appUpdate.flavorSwitchCaption}
          onSwitchFlavor={appUpdate.onPromptFlavorSwitch}
        />
      )
    }

    if (settingsRoute.name === 'changelog') {
      return <ChangelogScreen onBack={() => setSettingsRoute({ name: 'about' })} />
    }

    if (settingsRoute.name === 'licenses') {
      return <OpenSourceScreen onBack={() => setSettingsRoute({ name: 'about' })} />
    }

    return (
      <CategorySettingsScreen
        prefs={prefs}
        enabledCount={enabledIds.length}
        presetLabel={presets.activePreset?.name}
        restoreFactory={Boolean(presets.activePreset?.builtin)}
        recommend={{
          enabled: recommendEnabled,
          ready: recommendReadiness.ready,
          scopedDocs: recommendReadiness.scopedDocs,
          requiredDocs: recommendReadiness.requiredDocs,
          onChange: (enabled) => update((prev) => setRecommendEnabled(prev, enabled)),
        }}
        onReorder={(order) => update((prev) => setCategoryOrder(prev, order))}
        onToggleVisible={(id) => update((prev) => toggleCategoryVisible(prev, id))}
        onToggleAutoRefresh={(enabled) =>
          update((prev) => setAutoRefreshOnCategorySwitch(prev, enabled))
        }
        onEditSources={(id) => setSettingsRoute({ name: 'category-sources', categoryId: id, returnTo: settingsRoute.returnTo })}
        onEditCategory={(id) => setSettingsRoute({ name: 'category-edit', categoryId: id, returnTo: settingsRoute.returnTo })}
        onNewCategory={() => setSettingsRoute({ name: 'category-edit', returnTo: settingsRoute.returnTo })}
        onOpenChannels={() => setSettingsRoute({ name: 'channels', returnTo: settingsRoute.returnTo })}
        onResetLayout={(opts) => {
          if (presets.activePreset?.builtin) {
            presets.restoreFactory()
            return
          }
          update((prev) => resetCategoryLayout(prev, opts))
        }}
        onBack={() => setSettingsRoute(settingsBackRoute(settingsRoute))}
      />
    )
  }

  const renderTab = () => {
    if (focusSource) {
      return (
        <FeedScreen
          layoutPaused={browserOpen}
          watchUnreadCount={watchUnreadCount}
          onOpenWatch={() => setSettingsRoute({ name: 'source-watch' })}
          title={focusSource.name}
          caption={focusSource.url.replace(/^https?:\/\//, '').slice(0, 38)}
          articles={focusArticles}
          statuses={statuses.filter((status) => status.sourceId === focusSource.id)}
          refreshing={refreshing}
          refreshProgress={refreshProgress}
          loadingMore={loadingMore}
          paginationState={paginationState([focusSource.id])}
          lastUpdated={lastUpdated}
          readIds={readIds}
          laterIds={laterIds}
          prestoredIds={prestore.articleIds}
          showLead={false}
          homeFeedLayout={prefs.homeFeedLayout}
          onHomeFeedLayoutChange={(layout) => update((prev) => setHomeFeedLayout(prev, layout))}
          offline={offline}
          translationPrefs={prefs.translation}
          customSources={prefs.customSources}
          onRefresh={runRefresh}
          onLoadMore={() => void loadMore([focusSource.id])}
          onOpen={openArticle}
          onBack={closeSourceFeed}
          resolvedTheme={resolvedTheme}
          catalogSource={focusSource.kind === 'web-catalog' ? focusSource : undefined}
          sidebarMode={sidebarChrome}
        />
      )
    }

    if (tab === 'books') {
      return <BookShelf onOpenNavigation={sidebarChrome ? openNavDrawerFromChrome : undefined} onBack={!isWide && !sidebarChrome ? leaveBooks : undefined}
        translationPrefs={prefs.translation} readAloudPrefs={prefs.readAloud}
        onReadAloudPrefsChange={(readAloud) => update((prev) => ({ ...prev, readAloud }))}
        onReadAloudSettings={(id) => { setTranslationReturnBook(id); setSettingsRoute({ name: 'read-aloud' }) }}
        resolvedTheme={resolvedTheme} onToggleTheme={() => update(prev => ({ ...prev, theme: resolvedTheme === 'dark' ? 'light' : 'dark' }))} resumeTranslationBook={settingsRoute?null:translationReturnBook} onConsumeResume={clearTranslationBookReturn}
        onTranslationSettings={(id) => { setTranslationReturnBook(id); setSettingsRoute({ name: 'translation' }) }} />
    }

    if (tab === 'me') {
      return (
        <MeScreen
          later={later}
          historyCount={readingHistory.length}
          readCount={readIds.size}
          customSourcesSummary={customSourcesSummary}
          categoriesSummary={`${regularCategories.length} 个启用分类 · ${
            prefs.autoRefreshOnCategorySwitch !== false ? '切换自动刷新开启' : '切换自动刷新已关闭'
          }`}
          presetsSummary={`${presets.activePreset?.name ?? '未选择'} · ${regularCategories.length} 分类 · ${enabledIds.length} 源`}
          typographySummary={typographySummary}
          appearanceSummary={appearanceSummary}
          translationSummary={translationSummary}
          readAloudSummary={readAloudSummary}
          aiSummary={aiSummary}
          proxySummary={proxySummary}
          storageSummary={storageSummary}
          accountSummary={syncStatusCaption(cloudSync.status, {
            authenticated: account.status === 'authenticated',
          })}
          hasUpdate={appUpdate.hasUpdate}
          availableVersion={appUpdate.availableVersion}
          onBackToReading={readerReturnArticle ? restoreReaderFromSettings : undefined}
          onOpenLater={() => setSettingsRoute({ name: 'later' })}
          onOpenHistory={() => setSettingsRoute({ name: 'history' })}
          onOpenLocalSearch={() => setSettingsRoute({ name: 'local-search' })}
          onOpenCustomSources={() => setSettingsRoute({ name: 'custom-sources' })}
          onOpenFeedStore={() => setSettingsRoute({ name: 'feed-store' })}
          onOpenCategories={() => setSettingsRoute({ name: 'categories', returnTo: 'me' })}
          onOpenPresets={() => setSettingsRoute({ name: 'presets' })}
          onOpenSourceWatch={() => setSettingsRoute({ name: 'source-watch' })}
          watchUnreadCount={watchUnreadCount}
          onOpenTypographySettings={() => setSettingsRoute({ name: 'typography' })}
          onOpenAppearanceSettings={() => setSettingsRoute({ name: 'appearance' })}
          onOpenTranslationSettings={() => setSettingsRoute({ name: 'translation' })}
          onOpenWikiSettings={() => setWikiSettingsRequest(n => n + 1)}
          onOpenReadAloudSettings={() => setSettingsRoute({ name: 'read-aloud' })}
          onOpenAiSettings={() => setSettingsRoute({ name: 'ai' })}
          onOpenProxySettings={() => setSettingsRoute({ name: 'proxy' })}
          onOpenStorageSettings={() => setSettingsRoute({ name: 'storage' })}
          onOpenAccountSync={() => setSettingsRoute({ name: 'account-sync' })}
          onOpenAbout={() => setSettingsRoute({ name: 'about' })}
        />
      )
    }

    if (tab === 'sites') {
      const allFrameworkSites = cmsSources.map((s) => ({
        source: s,
        hint: s.frameworkHint!,
      }))
      return (
        <SiteScreen
          key="cms-site-workspace"
          sites={allFrameworkSites}
          activeSiteId={selectedCmsId ?? allFrameworkSites[0]?.source.id}
          readIds={readIds}
          onOpen={(article) => {
            const official = cmsOfficialPlaybackUrl(article.sourceId, article.originUrl)
            if (!official) { openArticle(article); return }
            if (Capacitor.getPlatform() === 'android') openBrowserWithUrl(official)
            else window.open(official, '_blank', 'noopener,noreferrer')
          }}
          onSelectSite={(id) => {
            setSelectedCmsId(id)
          }}
          onManageSites={() => {
            setTab('me')
            setSettingsRoute({ name: 'custom-sources' })
          }}
          onBack={() => {
            setSelectedCmsId(null)
            setTab('today')
          }}
        />
      )
    }

    const activeFilterSource = categoryFilterSourceId
      ? findSource(categoryFilterSourceId, prefs.customSources)
      : null

    return (
      <FeedScreen
        layoutPaused={browserOpen}
        key={`preset:${activePresetId}`}
        initialHomeMount={!startupReady && mainSurfaceVisible && !settingsRoute && Capacitor.getPlatform() === 'android'}
        watchUnreadCount={watchUnreadCount}
        onOpenWatch={() => setSettingsRoute({ name: 'source-watch' })}
        title={BRAND_TITLE}
        caption={
          activeFilterSource
            ? `${chineseDate()} · ${activeCategory?.label ?? ''} · ${activeFilterSource.name}`
            : `${chineseDate()} · ${activeCategory?.label ?? ''} · ${categorySourceIds.length} 源`
        }
        articles={displayedArticles}
        statuses={statuses.filter((status) => listScopeIds.includes(status.sourceId))}
        refreshing={refreshing}
        refreshProgress={refreshProgress}
        loadingMore={loadingMore}
        paginationState={paginationState(listScopeIds)}
        lastUpdated={lastUpdated}
        readIds={readIds}
        laterIds={laterIds}
        prestoredIds={prestore.articleIds}
        showLead
        homeFeedLayout={prefs.homeFeedLayout}
        onHomeFeedLayoutChange={(layout) => update((prev) => setHomeFeedLayout(prev, layout))}
        resolvedTheme={resolvedTheme}
        offline={offline}
        categories={categories}
        categoryId={categoryId}
        onCategoryChange={handleCategoryChange}
        availableSources={availableCategorySources}
        selectedSourceId={categoryFilterSourceId}
        onSelectSource={setCategoryFilterSourceId}
        favoriteSourceIds={prefs.favoriteSourceIds}
        onToggleFavoriteSource={handleToggleFavoriteSource}
        onRenameSource={handleRenameSource}
        onRemoveSource={
          categoryId === FAVORITES_CATEGORY_ID || categoryId === RECOMMEND_CATEGORY_ID
            ? undefined
            : handleRemoveCategorySource
        }
        moveTargetCategories={
          categoryId === FAVORITES_CATEGORY_ID || categoryId === RECOMMEND_CATEGORY_ID
            ? []
            : regularCategories.filter(
                (category) => category.id !== categoryId && !isAggregateCategoryId(category.id),
              )
        }
        onMoveSourceToCategory={
          categoryId === FAVORITES_CATEGORY_ID || categoryId === RECOMMEND_CATEGORY_ID
            ? undefined
            : handleMoveSourceToCategory
        }
        onRemoveCategory={handleRemoveCategory}
        onRenameCategory={handleRenameCategory}
        onMoveCategory={handleMoveCategory}
        articlesForCategory={articlesForCategory}
        translationPrefs={prefs.translation}
        customSources={prefs.customSources}
        onRefresh={runRefresh}
        onLoadMore={() => void loadMore(listScopeIds)}
        onOpen={openArticle}
        onBrandTap={onBrandTap}
        onOpenLocalSearch={() => setSettingsRoute({ name: 'local-search' })}
        pullRefreshSeq={todayPullRefreshSeq}
        catalogSource={activeFilterSource?.kind === 'web-catalog' ? activeFilterSource : undefined}
        sidebarMode={sidebarChrome}
        onOpenNavDrawer={() => setNavDrawerOpen(true)}
      />
    )
  }

  // Feed and article toolbars use the editorial raised surface; settings and other
  // workspaces keep their existing page surface. The reader owns this while open.
  const statusBarSurface = reading
    ? (prefs.einkMode ? 'page' : 'toolbar')
    : !activeSiteId && !settingsRoute && !showSchemeOnboarding && !eggOpen &&
      (Boolean(focusSource) || tab === 'today')
      ? 'toolbar'
      : 'page'

  // 桌面侧栏与移动端 NavDrawer 共用同一套导航模型与回调。
  const navProps = {
    categories,
    activeCategoryId: categoryId,
    onCategoryChange: (newId: CategoryId) => {
      setCategoryId(newId)
      setCategoryFilterSourceId(null)
      setTab('today')
      setSettingsRoute(null)
      setFocusSourceId(null)
    },
    activeTab: tab,
    settingsRouteName: settingsRoute ? settingsRoute.name : null,
    laterCount: later.length,
    historyCount: readingHistory.length,
    theme: prefs.theme,
    resolvedTheme,
    hasUpdate: appUpdate.hasUpdate,
    onToggleTheme: () => {
      update((prev) => setThemeMode(prev, resolvedTheme === 'dark' ? 'light' : 'dark'))
    },
    scheme: prefs.scheme,
    onPickTheme: (mode: ThemeMode) => update((prev) => setThemeMode(prev, mode)),
    onPickScheme: (picked: ThemeScheme) => update((prev) => selectThemeScheme(prev, picked)),
    presetSwitcher: presetSwitcherConfig,
    onNavigateHome: () => {
      setTab('today')
      setSettingsRoute(null)
      setFocusSourceId(null)
    },
    onNavigateBooks: () => {
      if (tab !== 'books') booksReturnTab.current = tab === 'me' ? 'me' : 'today'
      setTab('books')
      setSettingsRoute(null)
      setFocusSourceId(null)
      setFocusReturnRoute(null)
      setReaderReturnArticle(null)
    },
    onNavigateLater: () => setSettingsRoute({ name: 'later' }),
    onNavigateHistory: () => setSettingsRoute({ name: 'history' }),
    onNavigateSettings: () => {
      setTab('me')
      setSettingsRoute(null)
    },
    onNavigateAbout: () => setSettingsRoute({ name: 'about' }),
    onBrandTap,
    // 仅 drawer 变体消费（桌面用顶栏信源栏）；桌面侧栏收到但忽略。
    sourceFilter: {
      sources: availableCategorySources,
      selectedSourceId: categoryFilterSourceId,
      onSelect: (id: string | null) => {
        setCategoryFilterSourceId(id)
        setFocusReturnRoute(null)
        setFocusSourceId(null)
        setReaderReturnArticle(null)
        setReaderReturnSiteId(null)
        setSettingsRoute(null)
        setTab('today')
      },
    },
    sourcesCollapsed: Boolean(prefs.sourceSectionCollapsed),
    onToggleSourcesCollapsed: () =>
      update((prev) => setSourceSectionCollapsed(prev, !prev.sourceSectionCollapsed)),
  }

  return (
    <NavDrawerOpenContext.Provider
      value={sidebarChrome && !activeSiteId ? openNavDrawerFromChrome : null}
    >
    <ArticleImagePolicyProvider mode={prefs.articleImageMode}>
    <AppShell statusBarSurface={statusBarSurface}>
      <BrowserLauncher onVisibilityChange={setBrowserOpen} />
      <div className="flex h-full w-full flex-row overflow-hidden">
        {isWide && !activeSiteId && <DesktopSidebar {...navProps} />}

        {/*
          风格引导期间把内容区搁起：Chrome 69–84 用 display:none 兼容回退，Chrome 85+
          渐进增强为 content-visibility:hidden。两条路径都保留 React DOM/状态，并让下层长列表
          退出主题预览的渲染热路径；现代内核额外保留布局盒与滚动状态。
        */}
        {startupReady && <WatchBanner onOpen={openArticle} onOpenInbox={() => {
          setSettingsRoute({ name: 'source-watch' })
          window.dispatchEvent(new Event('newsnook:source-watch-open-inbox'))
        }} />}
        <main
          className={`relative flex min-h-0 flex-1 flex-col overflow-hidden bg-ink${
            showSchemeOnboarding || browserOpen ? ' content-parked' :
              reading && !settingsRoute && !activeSiteId && (tab === 'today' || focusSource) ? ' feed-under-reader' : ''
          }`}
        >
          {activeSiteId === 'zhihu' ? (
            <Suspense
              fallback={
                <StartupPending pending={mainSurfaceVisible}><div role="status" className="flex h-full items-center justify-center font-mono text-[12px] text-paper-faint">
                  正在打开知乎工作区…
                </div></StartupPending>
              }
            >
              <ZhihuWorkspace
                onExit={leaveActiveSite}
                backHandlerRef={siteBackHandlerRef}
                presetSwitcher={presetSwitcherConfig}
                fontScale={prefs.typography.fontScale}
                onFontScale={(next) =>
                  update((prev) => updateTypography(prev, { fontScale: next }))
                }
                speedReadConfig={speedReadConfig}
                historyTarget={historyZhihuTarget}
                onHistoryTargetConsumed={() => setHistoryZhihuTarget(null)}
                onHistoryChange={() => setReadingHistory(listReadingHistory())}
              />
            </Suspense>
          ) : activeSiteId === 'linuxdo' ? (
            <Suspense
              fallback={
                <StartupPending pending={mainSurfaceVisible}><div role="status" className="flex h-full items-center justify-center font-mono text-[12px] text-paper-faint">
                  正在打开 Linux.do 工作区…
                </div></StartupPending>
              }
            >
              <LinuxDoWorkspace
                onExit={leaveActiveSite}
                backHandlerRef={siteBackHandlerRef}
                presetSwitcher={presetSwitcherConfig}
                historyTarget={historyLinuxDoTarget}
                onHistoryTargetConsumed={() => setHistoryLinuxDoTarget(null)}
                onHistoryChange={() => setReadingHistory(listReadingHistory())}
              />
            </Suspense>
          ) : (
            <>
              <Suspense fallback={<StartupPending pending={mainSurfaceVisible && !settingsRoute}><div role="status" className="page-x min-h-0 flex-1 py-4 text-sm text-paper-muted">正在打开页面…</div></StartupPending>}>
                <FeedSurface
                  browserOpen={browserOpen}
                  covered={Boolean((reading || browserOpen) && (focusSource || tab === 'today'))}
                >
                  {renderTab()}
                </FeedSurface>
              </Suspense>

              {readAloudUiEnabled && (
                <Suspense fallback={null}>
                  <GlobalReadAloudBar currentReaderArticleId={reading?.id ?? null} safeBottom={tab === 'books'} />
                </Suspense>
              )}

              {!focusSource && tab !== 'sites' && tab !== 'books' && !sidebarChrome && (
                <TabBar
                  active={tab}
                  laterCount={later.length}
                  watchUnreadCount={watchUnreadCount}
                  hasUpdate={appUpdate.hasUpdate}
                  onChange={(key) => {
                    // Tab taps are urgent; Suspense shows a loading state for cold tabs.
                    setFocusSourceId(null)
                    setFocusReturnRoute(null)
                    if (key !== 'me') setReaderReturnArticle(null)
                    setTab(key)
                  }}
                  onTodayDoubleTap={() => setTodayPullRefreshSeq((seq) => seq + 1)}
                  presetSwitcher={{ ...presetSwitcherConfig, onOpenBookshelf: navProps.onNavigateBooks }}
                />
              )}

              <Suspense fallback={
                <StartupPending pending={mainSurfaceVisible}><div role="status" className="page-x py-4 text-sm text-paper-muted">
                  正在打开设置…
                </div></StartupPending>
              }>
                {renderSettings()}
              </Suspense>
            </>
          )}
        </main>
      </div>

      <DlnaCastBanner />


      {sidebarChrome && !activeSiteId && (
        <NavDrawer
          open={navDrawerOpen}
          edgeEnabled={mainSurfaceVisible && !settingsRoute && !eggOpen && !focusSource && tab === 'today'}
          onClose={() => setNavDrawerOpen(false)}
          onOpen={() => setNavDrawerOpen(true)}
          onExitSidebarMode={() => {
            setNavDrawerOpen(false)
            update((prev) => setSidebarMode(prev, false))
          }}
          {...navProps}
        />
      )}

      <EasterEggShell open={eggOpen} onClose={() => setEggOpen(false)}>
        <CurrentEasterEgg onClose={() => setEggOpen(false)} />
      </EasterEggShell>

      {reading && (
        <div className="reader-entrance absolute inset-0 z-30 pointer-events-none">
        {readerShellOnly ? (
        <ReaderEntranceShell article={reading} onBack={closeReader} />
      ) : (
        <Suspense fallback={
          <StartupPending pending={!browserOpen}>
            <ReaderEntranceShell article={reading} onBack={closeReader} shared={Boolean(sharedEntry?.payload)} />
          </StartupPending>
        }>
          <ReaderScreen
            article={reading}
            startupVisible={!browserOpen}
            saved={laterIds.has(reading.id)}
            onClose={closeReader}
            onToggleLater={toggleLater}
            onCacheChange={handleBodyCacheChange}
            overlayCloserRef={readerOverlayCloserRef}
            translationPrefs={prefs.translation}
            onTranslationPrefsChange={(patch) =>
              update((prev) => ({
                ...prev,
                translation: { ...prev.translation, ...patch },
              }))
            }
            onOpenTranslationSettings={() => {
              setReaderReturnArticle(reading)
              setReaderReturnSiteId(activeSiteId)
              if (activeSiteId) leaveActiveSite()
              setReading(null)
              setSettingsRoute({ name: 'translation' })
              setTab('me')
            }}
            readAloudPrefs={prefs.readAloud}
            customSources={prefs.customSources}
            einkMode={Boolean(prefs.einkMode)}
            wifiOnlyAutoLoadMedia={Boolean(prefs.wifiOnlyAutoLoadMedia)}
            articleImageMode={prefs.articleImageMode}
            fontScale={prefs.typography.fontScale}
            onTypographyChange={(patch) => update((prev) => updateTypography(prev, patch))}
            onOpenSettings={() => {
              setReaderReturnArticle(reading)
              setReaderReturnSiteId(activeSiteId)
              if (activeSiteId) leaveActiveSite()
              setReading(null)
              setSettingsRoute(null)
              setTab('me')
            }}
            onOpenRelated={openArticle}
          />
        </Suspense>
        )}
        </div>
      )}

      {showOpenInAppBanner && openInAppUrl && (
        <OpenInAppBanner href={openInAppUrl} onDismiss={() => setOpenInAppDismissed(true)} />
      )}

      {(wikiReady || wikiSettingsRequest > 0 || Boolean(reading) || Boolean(activeSiteId)) && (
        <Suspense fallback={null}>
          <WikiSelectionLayer settingsRequest={wikiSettingsRequest} />
        </Suspense>
      )}

      <SchemeOnboardingPrompt
        open={showSchemeOnboarding}
        initialScheme={prefs.scheme}
        customScheme={prefs.customScheme}
        onConfirm={confirmSchemeOnboarding}
        onDismiss={dismissSchemeOnboarding}
        closeRef={schemeOnboardingCloserRef}
      />

      <SyncOnboardingPrompt
        open={showSyncOnboarding}
        onSignIn={() => {
          dismissSyncOnboarding()
          openAccountSync()
        }}
        onDismiss={dismissSyncOnboarding}
      />

      {/* 阅读器盖在最上层时不打扰，等回到列表再说 */}
      <SyncToast
        toast={reading ? null : syncToast}
        onDismiss={() => setSyncToast(null)}
        onAction={openAccountSync}
      />


      <ConfirmDialog
        open={deepLinkError}
        title="打不开这条分享"
        message="链接可能已损坏或被截断。请让分享的人重新发一次，或先在首页看看今天的更新。"
        confirmLabel="知道了"
        cancelLabel="关闭"
        onConfirm={dismissDeepLinkError}
        onCancel={dismissDeepLinkError}
      />
      {appUpdate.dialogOpen && appUpdate.dialogRelease && (
        <Suspense fallback={null}>
          <UpdateDialog
            open={appUpdate.dialogOpen}
            release={appUpdate.dialogRelease}
            localVersion={appUpdate.localVersion}
            onUpdate={appUpdate.onUpdate}
            onLater={appUpdate.onLater}
            onSkip={appUpdate.onSkip}
            allowPermanentSkip={appUpdate.dialogOrigin === 'manual'}
          />
        </Suspense>
      )}
      <OptionPickerDialog
        open={appUpdate.trackPickerOpen}
        title="更新通道"
        value={appUpdate.updateTrack}
        options={[
          { id: 'stable', label: '正式版 · 稳定更新，推荐日常使用' },
          { id: 'beta', label: '内测版 · 提前体验开发中的版本' },
        ]}
        onChange={appUpdate.onChangeUpdateTrack}
        onCancel={appUpdate.onCloseTrackPicker}
      />
      <ConfirmDialog
        open={appUpdate.betaConfirmOpen}
        title="加入内测版"
        message="内测版会更早收到开发中的新版本，更新更频繁，也可能存在尚未发现的稳定性问题。加入后只改变更新订阅，不会在当前正式版中提前开启任何业务功能。"
        confirmLabel="加入内测"
        cancelLabel="取消"
        onConfirm={appUpdate.onConfirmBetaTrack}
        onCancel={appUpdate.onCancelBetaTrack}
      />
      <ConfirmDialog
        open={appUpdate.installPermissionOpen}
        title="需要安装权限"
        message="更新需要允许安装未知应用。请在系统设置中开启后返回继续。"
        confirmLabel="去设置"
        cancelLabel="取消"
        onConfirm={appUpdate.onConfirmInstallPermission}
        onCancel={appUpdate.onCancelInstallPermission}
      />
      <ConfirmDialog
        open={appUpdate.flavorConfirmOpen}
        title="切换安装包"
        message={appUpdate.flavorConfirmMessage}
        confirmLabel="下载并安装"
        cancelLabel="取消"
        onConfirm={() => void appUpdate.onConfirmFlavorSwitch()}
        onCancel={appUpdate.onCancelFlavorSwitch}
      />
      <ConfirmDialog
        open={appUpdate.flavorErrorOpen}
        title="无法切换"
        message={appUpdate.flavorErrorMessage}
        confirmLabel="知道了"
        cancelLabel="关闭"
        onConfirm={appUpdate.onDismissFlavorError}
        onCancel={appUpdate.onDismissFlavorError}
      />
    </AppShell>
    </ArticleImagePolicyProvider>
    </NavDrawerOpenContext.Provider>
  )
}
