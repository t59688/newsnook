import { useAfterFirstDraw } from '../hooks/useAfterFirstDraw'
import { flushSync } from 'react-dom'
import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, EyeOff, Loader2, Menu, RotateCw, Search, X } from 'lucide-react'
import { WatchInboxButton } from '../features/sourceWatch/WatchInboxButton'

import { ArticleRow, LeadStory } from '../components/ArticleItem'
import { useStartupReady } from '../hooks/useStartupReadiness'
import { scheduleIdleWork } from '../lib/idleWork'
import { ViewportArticleRow } from '../components/ViewportArticleRow'
import { BrandLogo } from '../components/BrandLogo'
import { CategoryRail, type CategoryRailGestureHandle } from '../components/CategoryRail'
import { FeedLayoutSwitcher } from '../components/FeedLayoutSwitcher'
import { FeedSkeleton } from '../components/FeedSkeleton'
import { PullIndicator } from '../components/PullIndicator'
import { SourceFilterChips } from '../components/SourceFilterChips'
import { ContextActionMenu } from '../components/ContextActionMenu'
import type { Point } from '../lib/contextActions'
import { useIsDesktop } from '../hooks/useMediaQuery'
import { usePullToRefresh } from '../hooks/usePullToRefresh'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useSwipeCategory, type SwipeDirection } from '../hooks/useSwipeCategory'
import { inkPulse, markRevealedAll, revealItems } from '../lib/motion'
import { isDrawerEdgeStart } from '../lib/edgeSwipeBack'
import { SCROLL_SURFACE_ATTR } from '../lib/gestureStyles'
import type { PaginationViewState } from '../lib/feedPagination'
import { chineseDate, dayBucket, relativeTime } from '../lib/time'
import type { Article, RefreshProgress, SourceStatus } from '../lib/types'
import { DEFAULT_TRANSLATION_PREFS } from '../features/translation/config'
import { useFeedTranslation } from '../features/translation/useFeedTranslation'
import type { TranslationPrefs } from '../features/translation/types'
import { useCatalogSession } from '../features/siteCatalog/useCatalogSession'
import { catalogProfileFor } from '../features/siteCatalog/profile'
import { catalogSearchRequest } from '../features/siteCatalog/requests'
import { RECOMMEND_CATEGORY_ID, type CategoryId, type NewsCategory } from '../sources/categories'
import type { HomeFeedLayout } from '../sources/preferences'
import { findSource, type NewsSource } from '../sources/registry'
import type { ResolvedTheme } from '../lib/theme'

const EMPTY_ARTICLE_IDS: ReadonlySet<string> = new Set()

interface Props {
  /** Only the initial Android home surface, never the source-focus or desktop route. */
  initialHomeMount?: boolean
  layoutPaused?: boolean
  title: string
  caption: string
  articles: Article[]
  statuses: SourceStatus[]
  refreshing: boolean
  refreshProgress?: RefreshProgress | null
  loadingMore?: boolean
  paginationState?: PaginationViewState
  lastUpdated?: number
  readIds: Set<string>
  laterIds: Set<string>
  /** 持久预存正文 ID；仅用于低权重云朵状态标记 */
  prestoredIds?: ReadonlySet<string>
  showLead: boolean
  /** 主首页信息流版式；未传时保持历史经典列表。 */
  homeFeedLayout?: HomeFeedLayout
  /** 切换首页信息流版式 */
  onHomeFeedLayoutChange?: (layout: HomeFeedLayout) => void
  /** 内容全部来自本地缓存，尚未拿到本次联网结果 */
  offline?: boolean
  categories?: NewsCategory[]
  categoryId?: CategoryId
  onCategoryChange?: (id: CategoryId) => void
  /** 当前分类下可供筛选的信源列表 */
  availableSources?: NewsSource[]
  /** 当前分类可移动到的普通分类（不含聚合分类与当前分类） */
  moveTargetCategories?: NewsCategory[]
  onMoveSourceToCategory?: (sourceId: string, targetCategoryId: CategoryId) => void
  /** 当前分类下选中的单个信源 ID（null 为全部） */
  selectedSourceId?: string | null
  /** 切换选中的单个信源 */
  onSelectSource?: (sourceId: string | null) => void
  favoriteSourceIds?: readonly string[]
  onToggleFavoriteSource?: (sourceId: string) => void
  onRenameSource?: (sourceId: string, name: string) => void
  onRemoveSource?: (sourceId: string) => void
  onRemoveCategory?: (categoryId: CategoryId) => void
  onRenameCategory?: (categoryId: CategoryId, name: string) => void
  onMoveCategory?: (categoryId: CategoryId, direction: -1 | 1) => void
  /** 预览邻页用：按分类取已缓存的文章，横滑时并排露出 */
  articlesForCategory?: (id: CategoryId) => Article[]
  translationPrefs?: TranslationPrefs
  /** 自定义源，用于刷新进度显示名称 */
  customSources?: NewsSource[]
  onRefresh: () => Promise<void>
  onLoadMore?: () => void
  onOpen: (article: Article) => void
  onBack?: () => void
  /** 仅主今日流品牌名「有所闻」时传入；单源标题不启用 */
  onBrandTap?: () => void
  /** 打开本地离线搜索；与 searchTemplate 的站内联网搜索是两回事 */
  onOpenLocalSearch?: () => void
  /** 全局关注动态收件箱。未读数量跨预设计算，不依赖当前信息流。 */
  onOpenWatch?: () => void
  watchUnreadCount?: number
  /** 递增时触发与下拉相同的刷新动画与加载（底栏双击速闻） */
  pullRefreshSeq?: number
  catalogSource?: NewsSource
  resolvedTheme?: ResolvedTheme
  /** 侧边栏模式：App 已完成断点门控（仅移动端布局为 true），本组件直接消费。 */
  sidebarMode?: boolean
  /** 打开导航侧边栏；仅品牌首页提供触发点（聚焦信源视图以返回键为锚点）。 */
  onOpenNavDrawer?: () => void
}

/** 邻页预览：排版与正式列表对齐，并恢复该分类上次滚动位置，避免滑入时先顶后跳 */
const CategoryPeek = memo(function CategoryPeek({
  articles,
  showLead,
  readIds,
  laterIds,
  prestoredIds,
  homeFeedLayout,
  scrollTop = 0,
  onOpen,
}: {
  articles: Article[]
  showLead: boolean
  readIds: Set<string>
  laterIds: Set<string>
  prestoredIds: ReadonlySet<string>
  homeFeedLayout: HomeFeedLayout
  scrollTop?: number
  onOpen: (article: Article) => void
}) {
  // 邻页预览只取前 8 篇，既满足横滑露出的视觉效果，又避免在横滑拖拽时三页 DOM 爆炸引发严重掉帧
  const previewArticles = useMemo(() => articles.slice(0, 8), [articles])
  const lead = showLead ? previewArticles.find((item) => item.image) : undefined
  const rest = useMemo(
    () => (lead ? previewArticles.filter((item) => item.id !== lead.id) : previewArticles),
    [previewArticles, lead],
  )
  const grouped = useMemo(() => {
    const map = new Map<string, Article[]>()
    rest.forEach((article) => {
      const key = dayBucket(article.publishedAt)
      const list = map.get(key)
      if (list) list.push(article)
      else map.set(key, [article])
    })
    return [...map.entries()]
  }, [rest])

  if (articles.length === 0) {
    return (
      <div className="h-full bg-ink px-4 pt-10">
        <div className="space-y-4">
          <div className="h-4 w-1/3 rounded bg-haze/80" />
          <div className="h-14 rounded-xl bg-haze/60" />
          <div className="h-14 rounded-xl bg-haze/50" />
          <div className="h-14 rounded-xl bg-haze/40" />
        </div>
        <p className="mt-8 text-center font-mono text-[10px] tracking-[0.14em] text-paper-faint">
          邻页加载中
        </p>
      </div>
    )
  }

  return (
    <div className="h-full overflow-hidden bg-ink">
      {/* 用位移模拟该分类上次的 scrollTop，松手进页后与真实列表对齐 */}
      <div style={{ transform: scrollTop ? `translateY(-${scrollTop}px)` : undefined }}>
        {lead && (
          <LeadStory
            article={lead}
            read={readIds.has(lead.id)}
            saved={laterIds.has(lead.id)}
            prestored={prestoredIds.has(lead.id)}
            onOpen={onOpen}
            revealed
            framed={homeFeedLayout === 'cards'}
            variant="lead"
          />
        )}
        {homeFeedLayout === 'cards' ? (
          <ul className="editorial-mobile-card-grid grid grid-cols-1 items-start gap-2.5 px-3.5 py-2.5 min-[360px]:grid-cols-2 min-[430px]:gap-3 min-[430px]:px-4">
            {rest.map((article) => (
              <ArticleRow
                key={article.id}
                article={article}
                read={readIds.has(article.id)}
                saved={laterIds.has(article.id)}
                prestored={prestoredIds.has(article.id)}
                onOpen={onOpen}
                revealed
                variant="compact-card"
              />
            ))}
          </ul>
        ) : (
          grouped.map(([bucket, items]) => (
            <div key={bucket}>
              <div className="page-x flex items-center gap-2.5 pt-5 pb-2">
                <span className="font-mono text-[11px] font-medium tracking-[0.18em] text-paper-muted/90">{bucket}</span>
                <span className="h-px w-8 bg-gradient-to-r from-haze/80 to-transparent" aria-hidden />
              </div>
              <ul className="divide-y divide-haze/35">
                {items.map((article) => (
                  <ArticleRow
                    key={article.id}
                    article={article}
                    read={readIds.has(article.id)}
                    saved={laterIds.has(article.id)}
                    prestored={prestoredIds.has(article.id)}
                    onOpen={onOpen}
                    revealed
                    variant="row"
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </div>
  )
})

export const FeedScreen = memo(function FeedScreen({
  initialHomeMount = false,
  layoutPaused = false,
  title,
  caption,
  articles,
  statuses,
  refreshing,
  refreshProgress,
  loadingMore = false,
  paginationState = 'unsupported',
  lastUpdated,
  readIds,
  laterIds,
  prestoredIds = EMPTY_ARTICLE_IDS,
  showLead,
  homeFeedLayout = 'classic',
  onHomeFeedLayoutChange,
  offline,
  categories,
  categoryId,
  onCategoryChange,
  availableSources,
  moveTargetCategories,
  onMoveSourceToCategory,
  selectedSourceId,
  onSelectSource,
  favoriteSourceIds,
  onToggleFavoriteSource,
  onRenameSource,
  onRemoveSource,
  onRemoveCategory,
  onRenameCategory,
  onMoveCategory,
  articlesForCategory,
  translationPrefs,
  customSources,
  onRefresh,
  onLoadMore,
  onOpen,
  onBack,
  onBrandTap,
  onOpenLocalSearch,
  onOpenWatch,
  watchUnreadCount = 0,
  pullRefreshSeq = 0,
  catalogSource,
  resolvedTheme,
  sidebarMode,
  onOpenNavDrawer,
}: Props) {
  // A covered mobile feed must not rebuild its entire desktop tree when
  // the browser player rotates. Reconcile once when the browser closes.
  const isDesktop = useIsDesktop(layoutPaused)
  const reduced = useReducedMotion()
  const isBrandedHome = title === '有所闻'
  /** 侧边栏模式 chrome：收起分类/信源栏，品牌栏让出导航触发点。 */
  const sidebarChrome = sidebarMode === true
  const useCompactCards = !isDesktop && homeFeedLayout === 'cards'
  const listRef = useRef<HTMLDivElement>(null)
  const pulseRef = useRef<HTMLSpanElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const categoryRailGestureRef = useRef<CategoryRailGestureHandle>(null)
  const followSwipe = useCallback((offset: number, width: number, animationMs: number) => {
    categoryRailGestureRef.current?.followSwipe(offset, width, animationMs)
  }, [])
  const wasRefreshing = useRef(refreshing)
  /** 各分类独立记住滚动位置，避免共用滚动容器时互相串位 */
  const scrollByCategory = useRef<Partial<Record<CategoryId, number>>>({})
  const activeCategoryRef = useRef(categoryId)
  const scrollTopRef = useRef(0)
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore

  const { session: catalogSession, state: catalogState } = useCatalogSession(catalogSource)
  const [searchQuery, setSearchQuery] = useState('')
  const [catalogMode, setCatalogMode] = useState<'search' | 'category' | null>(null)
  const [activeFwCat, setActiveFwCat] = useState<number | null>(null)
  /** 条目长按上下文菜单（触点锚定；首个动作：隐藏所在信源） */
  const [articleMenu, setArticleMenu] = useState<{ article: Article; anchor: Point } | null>(null)
  const handleArticleLongPress = useCallback((article: Article, anchor: Point) => {
    setArticleMenu({ article, anchor })
  }, [])
  const profile = catalogState.page?.profile ?? (catalogSource ? catalogProfileFor(catalogSource) : undefined)
  const searchTemplate = Boolean(profile?.search)
  const frameworkCategories = profile?.categories
  const searching = catalogMode === 'search' && catalogState.loading
  // Catalog pagination may contain duplicates. Deduplicate once per history
  // update instead of doing O(n²) findIndex work on every gesture render.
  const catalogArticles = useMemo(() => {
    if (catalogMode === null) return null
    const seen = new Set<string>()
    return catalogState.history.flatMap((page) => page.articles).filter((article) => {
      if (seen.has(article.id)) return false
      seen.add(article.id)
      return true
    })
  }, [catalogMode, catalogState.history])
  const searchResults = catalogMode === 'search' ? catalogArticles : null
  const searchError = catalogState.error ?? null
  const fwCatArticles = catalogMode === 'category' ? catalogArticles : null
  const fwCatLoading = catalogMode === 'category' && catalogState.loading
  const fwCatExhausted = catalogState.exhausted
  useEffect(() => {
    setCatalogMode(null)
    setActiveFwCat(null)
    setSearchQuery('')
    if (catalogSource) void catalogSession?.open({ method: 'GET', url: catalogSource.url })
  }, [catalogSession, catalogSource])
  const handleSearch = useCallback(() => {
    const request = profile && catalogSearchRequest(profile, searchQuery.trim())
    if (!request || !searchQuery.trim()) return
    setCatalogMode('search')
    setActiveFwCat(null)
    void catalogSession?.open(request)
  }, [profile, searchQuery, catalogSession])
  const clearSearch = useCallback(() => {
    catalogSession?.cancel()
    setSearchQuery('')
    setCatalogMode(null)
    if (catalogSource) void catalogSession?.open({ method: 'GET', url: catalogSource.url })
  }, [catalogSession, catalogSource])
  const selectFwCategory = useCallback((idx: number | null) => {
    setActiveFwCat(idx)
    setCatalogMode(idx === null ? null : 'category')
    const url = idx === null ? catalogSource?.url : frameworkCategories?.[idx]?.url
    if (url) void catalogSession?.open({ method: 'GET', url })
  }, [frameworkCategories, catalogSession, catalogSource?.url])
  const loadMoreFwCat = useCallback(() => { void catalogSession?.next() }, [catalogSession])

  const loadingMoreRef = useRef(loadingMore)
  loadingMoreRef.current = loadingMore
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null)
  const loadRequestedForRef = useRef('')
  const inkLineRef = useRef<HTMLDivElement>(null)
  const scrollFrameRef = useRef(0)
  /** 横滑提交后跳过列表入场动画，避免预览→正式页闪白/闪透明 */
  const skipRevealAfterSwipe = useRef(false)

  const activeTranslationPrefs = translationPrefs ?? DEFAULT_TRANSLATION_PREFS
  const { translations } = useFeedTranslation(
    articles,
    activeTranslationPrefs,
    { enabled: activeTranslationPrefs.translateFeed !== false },
  )

  const { containerRef, indicatorRef, phase, cancel: cancelPull, trigger: triggerPullRefresh } =
    usePullToRefresh({
      onRefresh,
      reduced,
      surfaceRef: listRef,
    })
  /**
   * 点品牌区回到顶部：滚真正承载 overflow 的 containerRef（listRef 只是内容壳）。
   * 平滑滚动并同步分类滚动记忆（切走再切回不跳回旧位置）。
   * 彩蛋连点计数照常——在顶时滚动为幂等 no-op，两者不冲突。
   */
  const scrollToFeedTop = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    // 特征检测：老 WebView 无 scrollTo 选项参数时退化为瞬时归零。
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    } else {
      el.scrollTop = 0
    }
    scrollTopRef.current = 0
    if (categoryId) scrollByCategory.current[categoryId] = 0
  }, [reduced, categoryId, containerRef])
  const lastPullRefreshSeq = useRef(pullRefreshSeq)

  useEffect(() => {
    if (pullRefreshSeq === lastPullRefreshSeq.current) return
    lastPullRefreshSeq.current = pullRefreshSeq
    if (refreshing) return
    triggerPullRefresh()
  }, [pullRefreshSeq, triggerPullRefresh, refreshing])

  const swipeCategories = categories ?? []
  const activeIndex = categoryId
    ? swipeCategories.findIndex((item) => item.id === categoryId)
    : -1
  const swipeEnabled = Boolean(onCategoryChange) && activeIndex >= 0 && swipeCategories.length > 1

  const neighbourOf = (direction: SwipeDirection) => {
    if (activeIndex < 0) return undefined
    return swipeCategories[direction === 'next' ? activeIndex + 1 : activeIndex - 1]
  }

  const prevCategory = neighbourOf('prev')
  const nextCategory = neighbourOf('next')

  const prevArticles = useMemo(
    () => (prevCategory && articlesForCategory ? articlesForCategory(prevCategory.id) : []),
    [prevCategory, articlesForCategory],
  )
  const nextArticles = useMemo(
    () => (nextCategory && articlesForCategory ? articlesForCategory(nextCategory.id) : []),
    [nextCategory, articlesForCategory],
  )

  const { dragX, transitionMs, containerWidth } = useSwipeCategory({
    containerRef: trackRef,
    activeKey: categoryId ?? undefined,
    disabled: !swipeEnabled,
    reduced,
    canGo: (direction) => Boolean(neighbourOf(direction)),
    onCommit: (direction) => {
      const target = neighbourOf(direction)
      if (!target) return
      skipRevealAfterSwipe.current = true
      onCategoryChange?.(target.id)
    },
    onHorizontalLock: cancelPull,
    onDragFrame: followSwipe,
    // 侧边栏模式下，上半左缘右滑让位给抽屉开启手势
    ignoreStart: sidebarMode
      ? (clientX, clientY) => isDrawerEdgeStart(clientX, clientY, window.innerHeight)
      : undefined,
  })

  // Limit only the initial DOM work, never the feed, translations, history or
  // neighboring-category model. A different scope must restore its full height.
  const initialRevealPending = useRef(true)
  const startupReady = useAfterFirstDraw(useStartupReady())
  const firstScope = useRef({ enabled: initialHomeMount && !isDesktop, categoryId, selectedSourceId })
  const sameScope = firstScope.current.enabled && !isDesktop && !catalogSource &&
    firstScope.current.categoryId === categoryId && firstScope.current.selectedSourceId === selectedSourceId
  const [rowBudget, setRowBudget] = useState(32)
  const capped = sameScope && articles.length > 64 && rowBudget < articles.length
  const finishTail = () => flushSync(() => setRowBudget(Infinity))
  useLayoutEffect(() => {
    if (!sameScope) firstScope.current.enabled = false
  }, [sameScope])
  useEffect(() => {
    if (!sameScope || !startupReady || rowBudget === Infinity) return
    if (!capped) { setRowBudget(Infinity); return }
    // Give input priority and grow in bounded chunks; no permanent virtualization.
    return scheduleIdleWork(() => startTransition(() => setRowBudget(n => n + 48)))
  }, [sameScope, startupReady, capped, rowBudget])

  const lead = showLead ? articles.find((item) => item.image) : undefined
  const rest = useMemo(
    () => (lead ? articles.filter((item) => item.id !== lead.id) : articles),
    [articles, lead],
  )

  const grouped = useMemo(() => {
    const map = new Map<string, Article[]>()
    rest.forEach((article) => {
      const key = dayBucket(article.publishedAt)
      const list = map.get(key)
      if (list) list.push(article)
      else map.set(key, [article])
    })
    return Array.from(map.entries())
  }, [rest])

  const mobileRows = capped ? rest.slice(0, rowBudget) : rest
  const mobileGroups = useMemo(() => {
    if (!capped) return grouped
    let remaining = rowBudget
    return grouped.flatMap(([day, rows]) => {
      if (remaining <= 0) return []
      const visible = rows.slice(0, remaining)
      remaining -= visible.length
      return [[day, visible] as [string, Article[]]]
    })
  }, [grouped, capped, rowBudget])

  // 列表内容变更时（分类切换/刷新）执行优雅入场交错；横滑翻页后跳过，避免闪动
  useLayoutEffect(() => {
    if (initialRevealPending.current && sameScope && articles.length && listRef.current?.querySelector('li.article-row-item, [data-reveal]')) {
      initialRevealPending.current = false
      markRevealedAll(listRef.current)
      return
    }
    if (skipRevealAfterSwipe.current) {
      skipRevealAfterSwipe.current = false
      if (listRef.current) markRevealedAll(listRef.current)
      return
    }
    if (listRef.current) {
      revealItems(listRef.current, reduced)
    }
  }, [categoryId, articles, reduced, sameScope])

  // 分类切换时，恢复该分类上次记住的滚动位置（若初次访问则平滑归零）
  useLayoutEffect(() => {
    const prevCat = activeCategoryRef.current
    activeCategoryRef.current = categoryId
    const container = containerRef.current
    if (!container) return

    const savedTop = (categoryId ? scrollByCategory.current[categoryId] : undefined) ?? 0
    if (prevCat !== categoryId) {
      container.scrollTop = savedTop
      scrollTopRef.current = savedTop
      const scale = 0.12 + Math.min(1, savedTop / 150) * 0.88
      inkLineRef.current?.style.setProperty('transform', `scaleX(${scale})`)
    }
  }, [categoryId, containerRef])

  useEffect(() => {
    if (wasRefreshing.current && !refreshing && pulseRef.current) {
      inkPulse(pulseRef.current, reduced)
    }
    wasRefreshing.current = refreshing
  }, [refreshing, reduced])

  useEffect(() => {
    loadRequestedForRef.current = ''
  }, [categoryId, selectedSourceId])

  useEffect(() => {
    const canLoadMore = paginationState === 'available' || paginationState === 'error'
    if (capped || !onLoadMoreRef.current || !canLoadMore) return
    const sentinel = loadMoreSentinelRef.current
    const root = containerRef.current
    if (!sentinel || !root) return

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0]
        if (!first?.isIntersecting) return
        if (loadingMoreRef.current) return
        const lastArticle = articles[articles.length - 1]
        const requestKey = `${categoryId ?? 'all'}:${selectedSourceId ?? 'all'}:${lastArticle?.id ?? ''}`
        if (!requestKey || loadRequestedForRef.current === requestKey) return
        loadRequestedForRef.current = requestKey
        onLoadMoreRef.current?.()
      },
      {
        root,
        rootMargin: '240px 0px',
        threshold: 0.01,
      },
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [articles, capped, categoryId, containerRef, paginationState, selectedSourceId])

  useEffect(
    () => () => {
      if (scrollFrameRef.current) window.cancelAnimationFrame(scrollFrameRef.current)
    },
    [],
  )

  const failed = statuses.filter((status) => status.state === 'error')
  const activeCategory = categories?.find((item) => item.id === categoryId)
  /** 单源筛选生效时顶栏改显信源名：「为什么只看到这些」一眼可见。 */
  const activeSourceName = availableSources?.find((source) => source.id === selectedSourceId)?.name
  const sidebarOrientation = sidebarChrome
    ? (activeSourceName ?? activeCategory?.label)
    : undefined
  /** 侧边栏模式下品牌栏口号换显当前分类名（或信源名），保持方位感；其余情况原样。 */
  const brandTagline = sidebarChrome
    ? (sidebarOrientation ?? '更大的世界，更好的判断')
    : '更大的世界，更好的判断'

  const swipeTransition =
    transitionMs > 0 ? `transform ${transitionMs}ms var(--ease-ink)` : 'none'
  // 下拉回弹只作用在纵向；切勿和横滑共用同一个 transition，否则松手归零会再播一遍水平滑入
  const onListScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const target = event.currentTarget
    const top = target.scrollTop
    if (capped && top > 0 && top + target.clientHeight * 2 >= target.scrollHeight) {
      setRowBudget(n => n + 48)
    }
    scrollTopRef.current = top
    if (categoryId) scrollByCategory.current[categoryId] = top
    if (scrollFrameRef.current) return
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = 0
      const scale = 0.12 + Math.min(1, scrollTopRef.current / 150) * 0.88
      inkLineRef.current?.style.setProperty('transform', `scaleX(${scale})`)
    })
  }

  const sourceCounts = useMemo(() => {
    const map: Record<string, number> = {}
    articles.forEach((a) => {
      map[a.sourceId] = (map[a.sourceId] || 0) + 1
    })
    return map
  }, [articles])

  const listBody = (
    <div ref={listRef} className="editorial-feed-list w-full max-w-[2400px] mx-auto pb-12">
      {lead && (
        <LeadStory
          key={lead.id}
          onLongPress={handleArticleLongPress}
          article={lead}
          read={readIds.has(lead.id)}
          saved={laterIds.has(lead.id)}
          prestored={prestoredIds.has(lead.id)}
          translated={translations.get(lead.id)}
          displayMode={activeTranslationPrefs.displayMode}
          onOpen={onOpen}
          onSourceClick={onSelectSource}
          framed={useCompactCards}
          variant={isDesktop ? 'banner' : 'lead'}
        />
      )}

      {searchTemplate && (
        <div className="page-x lg:px-6 xl:px-8 2xl:px-10 flex items-center gap-2 py-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-paper-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="站内搜索…"
              className="w-full rounded-xl border border-haze bg-ink py-2 pl-8 pr-8 text-[13px] text-paper placeholder:text-paper-muted/50 focus:border-cinnabar/40 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-paper-muted hover:text-paper"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleSearch}
            disabled={searching || !searchQuery.trim()}
            className="rounded-xl border border-haze bg-paper/5 px-3 py-2 font-mono text-[11px] text-paper-muted transition-colors hover:border-cinnabar/60 hover:text-paper disabled:opacity-40"
          >
            {searching ? <Loader2 size={13} className="animate-spin" /> : '搜索'}
          </button>
        </div>
      )}

      {searchError && (
        <p className="page-x lg:px-6 xl:px-8 2xl:px-10 py-2 text-[12px] text-red-400">{searchError}<button type="button" className="ml-3 text-cinnabar-fg" onClick={() => void catalogSession?.retry()}>重试</button></p>
      )}

      {frameworkCategories && frameworkCategories.length > 0 && (
        <div className="page-x lg:px-6 xl:px-8 2xl:px-10 flex gap-1.5 overflow-x-auto py-2 scrollbar-none">
          <button
            type="button"
            onClick={() => selectFwCategory(null)}
            className={`shrink-0 rounded-full px-3 py-1 text-[12px] transition-colors ${
              activeFwCat === null
                ? 'bg-cinnabar text-white'
                : 'bg-paper/10 text-paper-muted hover:bg-paper/20'
            }`}
          >
            全部
          </button>
          {frameworkCategories.map((cat, idx) => (
            <button
              key={cat.url}
              type="button"
              onClick={() => selectFwCategory(idx)}
              className={`shrink-0 rounded-full px-3 py-1 text-[12px] transition-colors ${
                activeFwCat === idx
                  ? 'bg-cinnabar text-white'
                  : 'bg-paper/10 text-paper-muted hover:bg-paper/20'
              }`}
            >
              {cat.title}
            </button>
          ))}
        </div>
      )}

      {searchResults !== null ? (
        <div className="page-x lg:px-6 xl:px-8 2xl:px-10">
          <div className="flex items-center justify-between py-2">
            <span className="font-mono text-[11px] text-paper-muted">
              搜索结果：{searchResults.length} 条
            </span>
            <button
              type="button"
              onClick={clearSearch}
              className="font-mono text-[11px] text-cinnabar-fg hover:text-cinnabar-fg"
            >
              返回列表
            </button>
          </div>
          <ul className="divide-y divide-haze">
            {searchResults.map((article) => (
              <ArticleRow
                key={article.id}
                onLongPress={handleArticleLongPress}
                article={article}
                read={readIds.has(article.id)}
                saved={laterIds.has(article.id)}
                prestored={prestoredIds.has(article.id)}
                onOpen={onOpen}
                variant="row"
              />
            ))}
          </ul>
          {!catalogState.exhausted && searchResults.length > 0 && <button type="button" disabled={searching} onClick={() => void catalogSession?.next()} className="my-4 rounded-xl border border-haze px-4 py-2 text-[12px] text-paper-muted">加载更多</button>}
          {!searching && !searchError && !searchResults.length && <p className="py-6 text-center text-[13px] text-paper-muted">未找到相关内容</p>}
        </div>
      ) : fwCatArticles !== null ? (
        <div className="page-x lg:px-6 xl:px-8 2xl:px-10">
          {fwCatLoading && !fwCatArticles.length && <FeedSkeleton showLead={false} />}
          <ul className="divide-y divide-haze">
            {fwCatArticles.map((article) => (
              <ArticleRow
                key={article.id}
                onLongPress={handleArticleLongPress}
                article={article}
                read={readIds.has(article.id)}
                saved={laterIds.has(article.id)}
                prestored={prestoredIds.has(article.id)}
                onOpen={onOpen}
                variant="row"
              />
            ))}
          </ul>
          {!fwCatExhausted && fwCatArticles.length > 0 && (
            <div className="flex justify-center py-6">
              <button
                type="button"
                onClick={loadMoreFwCat}
                disabled={fwCatLoading}
                className="rounded-xl border border-haze bg-paper/5 px-4 py-2 font-mono text-[11px] text-paper-muted transition-colors hover:border-cinnabar/60 hover:text-paper disabled:opacity-40"
              >
                {fwCatLoading ? <Loader2 size={13} className="animate-spin" /> : '加载更多'}
              </button>
            </div>
          )}
          {fwCatExhausted && fwCatArticles.length > 0 && (
            <p className="py-4 text-center font-mono text-[10px] text-paper-faint">没有更多了</p>
          )}
        </div>
      ) : (
        <>
          {articles.length === 0 && refreshing && (
            <FeedSkeleton showLead={showLead} layout={homeFeedLayout} />
          )}

          {articles.length === 0 && !refreshing && (
            <div className="page-x py-16 text-center text-[13px] leading-relaxed text-paper-faint">
              {selectedSourceId ? (
                <>
                  <p>该信源暂无已缓存文章。</p>
                  <button
                    type="button"
                    onClick={() => onSelectSource?.(null)}
                    className="mt-3 inline-flex items-center gap-1 rounded-full border border-haze bg-ink-raised px-3.5 py-1 text-[11.5px] text-paper-muted transition-colors hover:text-paper hover:border-paper-faint"
                  >
                    查看分类全部信源
                  </button>
                </>
              ) : categoryId === RECOMMEND_CATEGORY_ID ? (
                <p>
                  暂时没有可推荐的新内容：可能这批候选都读过了，或还没取到列表。
                  <br />
                  下拉刷新会拉取新内容并重算推荐。
                </p>
              ) : (
                <p>
                  还没有取到内容。
                  <br />
                  下拉刷新，或切换其他分类。
                </p>
              )}
            </div>
          )}

          {useCompactCards ? (
            /* 手机双列卡片：保留双列高密度，首条变为跨列编辑特写以建立阅读节奏。 */
            <ul className="editorial-mobile-card-grid grid grid-cols-1 items-start gap-2.5 px-3.5 py-2.5 min-[360px]:grid-cols-2 min-[430px]:gap-3 min-[430px]:px-4">
              {mobileRows.map((article) => (
                <ViewportArticleRow
                  key={article.id}
                  onLongPress={handleArticleLongPress}
                  article={article}
                  read={readIds.has(article.id)}
                  saved={laterIds.has(article.id)}
                  prestored={prestoredIds.has(article.id)}
                  translated={translations.get(article.id)}
                  displayMode={activeTranslationPrefs.displayMode}
                  onOpen={onOpen}
                  onSourceClick={onSelectSource}
                  variant="compact-card"
                />
              ))}
            </ul>
          ) : !isDesktop ? (
            /* 移动端经典单列时间线：按今天/昨天/更早分组 */
            mobileGroups.map(([bucket, items]) => (
              <div key={bucket} className="editorial-feed-day-group">
                <div className="editorial-feed-day page-x flex items-center gap-2.5 pt-5 pb-2 lg:px-6 xl:px-8 2xl:px-10">
                  <span className="font-mono text-[11px] font-medium tracking-[0.18em] text-paper-muted/90">{bucket}</span>
                  <span className="h-px w-8 bg-gradient-to-r from-haze/80 to-transparent" aria-hidden />
                </div>
                <ul className="editorial-feed-rows divide-y divide-haze/35">
                  {items.map((article) => (
                    <ViewportArticleRow
                      key={article.id}
                      onLongPress={handleArticleLongPress}
                      article={article}
                      read={readIds.has(article.id)}
                      saved={laterIds.has(article.id)}
                      prestored={prestoredIds.has(article.id)}
                      translated={translations.get(article.id)}
                      displayMode={activeTranslationPrefs.displayMode}
                      onOpen={onOpen}
                      onSourceClick={onSelectSource}
                      variant="row"
                    />
                  ))}
                </ul>
              </div>
            ))
          ) : homeFeedLayout === 'classic' ? (
            /* 桌面端经典单列时间线：居中舒适宽度，保持与移动端一致的经典阅读节奏 */
            <div className="editorial-feed-timeline mx-auto w-full max-w-4xl px-4 py-2">
              {grouped.map(([bucket, items]) => (
                <div key={bucket} className="editorial-feed-day-group">
                  <div className="editorial-feed-day flex items-center gap-2.5 pt-5 pb-2">
                    <span className="font-mono text-[11px] font-medium tracking-[0.18em] text-paper-muted/90">{bucket}</span>
                    <span className="h-px w-8 bg-gradient-to-r from-haze/80 to-transparent" aria-hidden />
                  </div>
                  <ul className="editorial-feed-rows divide-y divide-haze/35">
                    {items.map((article) => (
                      <ArticleRow
                        key={article.id}
                        article={article}
                        read={readIds.has(article.id)}
                        saved={laterIds.has(article.id)}
                        prestored={prestoredIds.has(article.id)}
                        translated={translations.get(article.id)}
                        displayMode={activeTranslationPrefs.displayMode}
                        onOpen={onOpen}
                        onSourceClick={onSelectSource}
                        variant="row"
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            /* 桌面端规则多列网格：双栏/多栏卡片杂志流 */
            <ul className="editorial-desktop-card-grid grid grid-cols-2 gap-4 px-6 py-4 xl:grid-cols-3 2xl:grid-cols-4 min-[2100px]:grid-cols-5 xl:px-8 2xl:px-10 min-[2100px]:gap-5">
              {rest.map((article) => (
                <ArticleRow
                  key={article.id}
                  article={article}
                  read={readIds.has(article.id)}
                  saved={laterIds.has(article.id)}
                  prestored={prestoredIds.has(article.id)}
                  translated={translations.get(article.id)}
                  displayMode={activeTranslationPrefs.displayMode}
                  onOpen={onOpen}
                  onSourceClick={onSelectSource}
                  variant="card"
                />
              ))}
            </ul>
          )}
        </>
      )}

      <footer hidden={capped}
        className={`page-x lg:px-6 xl:px-8 2xl:px-10 pt-10 pb-8 text-center font-mono text-[10px] leading-relaxed text-paper-faint ${
          articles.length === 0 && refreshing ? 'hidden' : ''
        }`}
      >
        {offline && !refreshing ? (
          <>
            <span className="text-paper-muted">
              离线内容 · 缓存于 {lastUpdated ? relativeTime(lastUpdated) : '较早'}
            </span>
            <br />
          </>
        ) : (
          <>
            {lastUpdated ? `更新于 ${relativeTime(lastUpdated)}` : '尚未更新'}
            <br />
          </>
        )}
        {chineseDate()} · 共 {articles.length} 条
        {paginationState === 'loading' && (
          <>
            <br />
            <span className="text-paper-muted">正在加载更早内容…</span>
          </>
        )}
        {paginationState === 'error' && articles.length > 0 && (
          <>
            <br />
            <button
              type="button"
              onClick={onLoadMore}
              className="mt-2 rounded-full border border-cinnabar/35 px-3 py-1.5 text-cinnabar-fg/85"
            >
              较早内容加载失败 · 点击重试
            </button>
          </>
        )}
        {paginationState === 'exhausted' && articles.length > 0 && (
          <>
            <br />
            <span className="text-paper-faint">已加载全部更早内容</span>
          </>
        )}
        {paginationState === 'unsupported' && articles.length > 0 && (
          <>
            <br />
            <span className="text-paper-faint">当前分类暂无可续载来源</span>
          </>
        )}
        {failed.length > 0 && (
          <>
            <br />
            <span className="text-cinnabar-fg/80">{failed.length} 个来源本次未取回</span>
          </>
        )}
      </footer>
      <div ref={loadMoreSentinelRef} className="h-px w-full" aria-hidden />
    </div>
  )

  const listScroller = (
    <div
      ref={containerRef}
      {...{ [SCROLL_SURFACE_ATTR]: '' }}
      onScroll={onListScroll}
      onKeyDownCapture={capped ? e => {
        if (e.key === 'End' || ((e.ctrlKey || e.metaKey) && e.key === 'f')) finishTail()
      } : undefined}
      className="scroll-hidden h-full overflow-x-hidden overflow-y-auto overscroll-contain bg-ink"
      style={{
        overflowAnchor: 'none',
      }}
    >
      {listBody}
    </div>
  )

  return (
    <section className="editorial-feed-shell relative flex min-h-0 flex-1 flex-col">
      <header className="editorial-feed-header relative z-20 shrink-0 pt-2 pb-1.5 border-b border-haze/30">
        <div className="page-x lg:px-6 xl:px-8 2xl:px-10 max-w-[2400px] mx-auto flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {sidebarChrome && !onBack && onOpenNavDrawer && (
              <button
                type="button"
                onClick={onOpenNavDrawer}
                aria-label="打开导航侧边栏"
                className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-transparent text-paper-muted transition-all hover:border-haze/60 hover:bg-ink-raised/50 hover:text-paper active:scale-95"
              >
                <Menu size={17} strokeWidth={1.7} />
              </button>
            )}
            {onBack && (
              <button type="button" onClick={onBack} aria-label="返回" className="-ml-1 p-1 hover:text-paper">
                <ChevronLeft size={18} strokeWidth={1.5} className="text-paper-muted" />
              </button>
            )}
            {isBrandedHome ? (
              <div className="flex min-w-0 items-center gap-2.5">
                {onBrandTap ? (
                  <button
                    type="button"
                    onClick={() => {
                      scrollToFeedTop()
                      onBrandTap()
                    }}
                    aria-label={
                      sidebarOrientation
                        ? `有所闻 · ${sidebarOrientation} - 返回顶部`
                        : '有所闻 - 返回顶部'
                    }
                    className="group flex min-w-0 items-end gap-1.5 py-1 transition-opacity hover:opacity-85 active:scale-[0.99] focus:outline-hidden"
                  >
                    <BrandLogo
                      resolvedTheme={resolvedTheme}
                      tight
                      size={18}
                      className="h-[18px] w-auto shrink-0 transition-transform duration-200 group-hover:scale-105 active:scale-95"
                    />
                    <span className="truncate font-display text-[13px] sm:text-[13.5px] font-normal tracking-[0.03em] text-paper-muted group-hover:text-paper transition-colors leading-none pb-[1px]">
                      {brandTagline}
                    </span>
                    <span className="sr-only">有所闻</span>
                  </button>
                ) : (
                  <div className="flex min-w-0 items-end gap-1.5 py-1">
                    <BrandLogo
                      resolvedTheme={resolvedTheme}
                      tight
                      size={18}
                      className="h-[18px] w-auto shrink-0"
                    />
                    <span className="truncate font-display text-[13px] sm:text-[13.5px] font-normal tracking-[0.03em] text-paper-muted leading-none pb-[1px]">
                      {brandTagline}
                    </span>
                    <span className="sr-only">有所闻</span>
                  </div>
                )}
                <div className="hidden lg:flex items-center gap-2.5 pl-2.5 border-l border-haze/60">
                  <p className="min-w-0 truncate font-mono text-[11px] lg:text-[11.5px] tracking-[0.12em] text-paper-faint">
                    {activeCategory?.caption || caption}
                  </p>
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full border border-haze/80 bg-ink-raised/60 text-[9.5px] lg:text-[10px] font-mono text-paper-faint">
                    {articles.length} 篇
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="min-w-0 truncate font-display text-[19px] sm:text-[20px] leading-tight text-paper md:text-[20px] lg:text-[22px]">
                  {title}
                </h1>
                <p className="hidden md:inline-block min-w-0 truncate font-mono text-[11px] lg:text-[11.5px] tracking-[0.12em] text-paper-faint">
                  {activeCategory?.caption || caption}
                </p>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full border border-haze/80 bg-ink-raised/60 text-[9.5px] lg:text-[10px] font-mono text-paper-faint">
                  {articles.length} 篇
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden lg:inline-block font-mono text-[11px] text-paper-faint">
              {lastUpdated ? `更新于 ${relativeTime(lastUpdated)}` : ''}
            </span>

            {onHomeFeedLayoutChange && (
              <FeedLayoutSwitcher
                layout={homeFeedLayout}
                onChange={onHomeFeedLayoutChange}
              />
            )}

            {onOpenWatch && <WatchInboxButton unreadCount={watchUnreadCount} onOpen={onOpenWatch} />}

            {onOpenLocalSearch && (
              <button
                type="button"
                onClick={onOpenLocalSearch}
                aria-label="本地搜索已缓存内容"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-transparent hover:border-haze/60 hover:bg-ink-raised/50 lg:rounded-lg lg:border-haze/70 lg:bg-ink-raised/50 lg:hover:bg-ink-raised lg:hover:border-paper-faint/30 transition-all text-paper-muted hover:text-paper active:scale-95"
              >
                <Search size={16} strokeWidth={1.7} />
              </button>
            )}

            <button
              type="button"
              onClick={() => void onRefresh()}
              aria-label="刷新"
              className={`relative h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-transparent hover:border-haze/60 hover:bg-ink-raised/50 text-paper-muted transition-all hover:text-paper active:scale-95 lg:h-8 lg:w-auto lg:rounded-lg lg:border-haze/70 lg:bg-ink-raised/50 lg:px-2.5 lg:hover:border-paper-faint/30 lg:hover:bg-ink-raised ${
                isBrandedHome && !sidebarChrome ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <RotateCw
                size={15.5}
                strokeWidth={1.7}
                className={`text-paper-muted ${refreshing ? 'animate-spin text-cinnabar-fg' : ''}`}
              />
              <span className="hidden lg:inline font-mono text-[11px] text-paper-muted">
                {refreshing ? '刷新中' : '刷新'}
              </span>
              <span
                ref={pulseRef}
                className="pointer-events-none absolute h-2 w-2 rounded-full bg-cinnabar opacity-0"
                aria-hidden
              />
            </button>
            {/* 侧边栏模式下底栏隐藏、双击刷新随之消失，顶栏补回显式刷新入口 */}
          </div>
        </div>

        {categoryId && categories && categories.length > 0 && onCategoryChange && !sidebarChrome && (
          <div className="mt-1 lg:hidden" data-tour="category-rail">
            <CategoryRail
              ref={categoryRailGestureRef}
              categories={categories}
              activeId={categoryId}
              onChange={onCategoryChange}
              dragX={dragX}
              containerWidth={containerWidth}
              transitionMs={transitionMs}
              reduced={reduced}
              onRemoveCategory={onRemoveCategory}
              onRenameCategory={onRenameCategory}
              onMoveCategory={onMoveCategory}
            />
          </div>
        )}

        {availableSources && availableSources.length > 0 && onSelectSource && !sidebarChrome && (
          <div className="mt-1 lg:mt-1.5">
            <SourceFilterChips
              sources={availableSources}
              selectedSourceId={selectedSourceId ?? null}
              onSelect={onSelectSource}
              counts={sourceCounts}
              favoriteSourceIds={favoriteSourceIds}
              onToggleFavorite={onToggleFavoriteSource}
              onRenameSource={onRenameSource}
              onRemoveSource={onRemoveSource}
              moveTargets={moveTargetCategories}
              onMoveSource={onMoveSourceToCategory}
            />
          </div>
        )}

        {refreshing && refreshProgress && phase === 'idle' && (
          <div className="page-x lg:px-6 xl:px-8 pt-1.5 pb-0.5 animate-fade-in">
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] leading-tight text-paper-muted">
              <span className="min-w-0 truncate">
                {(() => {
                  const currentSource = refreshProgress.pendingSourceIds
                    .map((id) => findSource(id, customSources))
                    .find((source) => Boolean(source))
                  const pendingCount = refreshProgress.pendingSourceIds.length
                  return currentSource
                    ? `正在同步 ${currentSource.name}${pendingCount > 1 ? ` · 另 ${pendingCount - 1} 个` : ''}`
                    : '正在同步信源…'
                })()}
              </span>
              <span className="shrink-0 tabular-nums text-cinnabar-fg font-medium">
                已同步 {refreshProgress.synced} / {refreshProgress.total}
              </span>
            </div>
          </div>
        )}

        <div className="page-x lg:px-6 xl:px-8 mt-1 h-px w-full">
          <div className="relative h-px w-full overflow-hidden bg-haze">
            <div
              ref={inkLineRef}
              className="h-px origin-left bg-gradient-to-r from-cinnabar/80 via-paper/30 to-transparent transition-[transform,width] duration-300 ease-out"
              style={{
                transform:
                  refreshing && refreshProgress && refreshProgress.total > 0
                    ? `scaleX(${Math.max(0.12, refreshProgress.completed / refreshProgress.total)})`
                    : 'scaleX(0.12)',
              }}
            />
            {refreshing && (!refreshProgress || refreshProgress.total === 0) && (
              <span className="ink-progress absolute inset-y-0 left-0 block w-1/3" aria-hidden />
            )}
          </div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden" data-tour="feed-list">
        <PullIndicator
          indicatorRef={indicatorRef}
          phase={phase}
          progress={refreshProgress}
          customSources={customSources}
        />

        <div
          ref={trackRef}
          className="relative h-full w-full"
          style={{ touchAction: swipeEnabled ? 'pan-y' : undefined }}
        >
          {/* 预先准备两侧各 8 条邻页预览。拖动期间只更新合成层，不再挂载 React 子树。 */}
          {swipeEnabled && prevCategory && (
            <div
              data-swipe-layer="prev"
              className="pointer-events-none absolute inset-0 overflow-hidden bg-ink"
              style={{
                transform: 'translate3d(-100%, 0, 0)',
                visibility: 'hidden',
                transition: swipeTransition,
                backfaceVisibility: 'hidden',
              }}
              aria-hidden
            >
              <CategoryPeek
                articles={prevArticles}
                showLead={showLead}
                readIds={readIds}
                laterIds={laterIds}
                prestoredIds={prestoredIds}
                homeFeedLayout={homeFeedLayout}
                scrollTop={scrollByCategory.current[prevCategory.id] ?? 0}
                onOpen={onOpen}
              />
            </div>
          )}

          {swipeEnabled ? (
            <div
              data-swipe-layer="current"
              className="absolute inset-0"
              style={{
                // 静止时不要让纵向滚动容器常驻合成层；Android WebView 在触摸
                // 序列被系统打断后，偶尔会让这种嵌套滚动层停止接收后续手势。
                transform:
                  dragX === 0 && transitionMs === 0
                    ? undefined
                    : `translate3d(${dragX}px, 0, 0)`,
                transition: swipeTransition,
                backfaceVisibility:
                  dragX === 0 && transitionMs === 0 ? undefined : 'hidden',
              }}
            >
              {listScroller}
            </div>
          ) : (
            listScroller
          )}

          {swipeEnabled && nextCategory && (
            <div
              data-swipe-layer="next"
              className="pointer-events-none absolute inset-0 overflow-hidden bg-ink"
              style={{
                transform: 'translate3d(100%, 0, 0)',
                visibility: 'hidden',
                transition: swipeTransition,
                backfaceVisibility: 'hidden',
              }}
              aria-hidden
            >
              <CategoryPeek
                articles={nextArticles}
                showLead={showLead}
                readIds={readIds}
                laterIds={laterIds}
                prestoredIds={prestoredIds}
                homeFeedLayout={homeFeedLayout}
                scrollTop={scrollByCategory.current[nextCategory.id] ?? 0}
                onOpen={onOpen}
              />
            </div>
          )}
        </div>
      </div>

      {articleMenu && (
        <ContextActionMenu
          open
          anchor={articleMenu.anchor}
          title={articleMenu.article.sourceName || articleMenu.article.sourceId}
          caption={`隐藏后，「${activeCategory?.label ?? '当前分类'}」将不再拉取该信源的文章`}
          actions={[
            {
              id: 'hide-source',
              label: `隐藏信源「${articleMenu.article.sourceName || '该信源'}」`,
              icon: EyeOff,
              onSelect: () => {
                onRemoveSource?.(articleMenu.article.sourceId)
                setArticleMenu(null)
              },
            },
          ]}
          onClose={() => setArticleMenu(null)}
        />
      )}
    </section>
  )
})
