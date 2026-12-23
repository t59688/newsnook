import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  ExternalLink,
  Film,
  Layers3,
  LayoutGrid,
  List,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { openContentLink } from '../features/browser/browserOpen'
import type { FrameworkHint } from '../features/frameworkDetect/types'
import type { NewsSource } from '../sources/registry'
import type { Article } from '../lib/types'
import { useCatalogSession } from '../features/siteCatalog/useCatalogSession'
import { catalogProfileFor } from '../features/siteCatalog/profile'
import { cmsOfficialPlaybackUrl } from '../features/siteCatalog/curatedVideoCatalog'
import { catalogSearchRequest } from '../features/siteCatalog/requests'
import { CatalogControls } from '../features/siteCatalog/CatalogControls'
import {
  CMS_WATCH_UPDATED_EVENT,
  clearCmsSearchHistory,
  clearCmsWatchHistory,
  listCmsSearchHistory,
  listCmsWatchHistory,
  recordCmsSearchQuery,
  recordCmsWatch,
  type CmsWatchEntry,
} from '../features/siteCatalog/watchHistory'
import {
  formatSiteBrandName,
  getSiteFrameworkInfo,
  isLikelyVideoArticle,
  parseArticlePosterMeta,
} from '../features/siteCatalog/uiUtils'
import { InkImage } from '../components/InkImage'
import { CmsHelpDialog } from '../components/CmsHelpDialog'
import { CmsGridCard } from '../components/CmsGridCard'
import { useHardwareBackLayer } from '../hooks/useHardwareBackLayer'

export interface SiteScreenProps {
  sites: { source: NewsSource; hint?: FrameworkHint }[]
  initialSiteId?: string | null
  activeSiteId?: string | null
  onSelectSite?: (siteId: string) => void
  onManageSites?: () => void
  readIds: Set<string>
  onOpen: (article: Article) => void
  onBack?: () => void
}

export const SiteScreen = memo(function SiteScreen({
  sites,
  initialSiteId,
  activeSiteId,
  onSelectSite,
  onManageSites,
  readIds,
  onOpen,
  onBack,
}: SiteScreenProps) {
  // 当前选中的站点
  const [selectedId, setSelectedId] = useState<string | undefined>(() => {
    return activeSiteId ?? initialSiteId ?? sites[0]?.source.id
  })

  // 当外部 activeSiteId 变化时同步更新
  useEffect(() => {
    if (activeSiteId && activeSiteId !== selectedId) {
      setSelectedId(activeSiteId)
    }
  }, [activeSiteId, selectedId])

  const currentSiteEntry = useMemo(() => {
    return sites.find((s) => s.source.id === selectedId) ?? sites[0]
  }, [sites, selectedId])

  const source = currentSiteEntry?.source
  const { session, state } = useCatalogSession(source)

  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [searchActive, setSearchActive] = useState(false)
  const [selectedUrl, setSelectedUrl] = useState('')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [siteSheetOpen, setSiteSheetOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [watchHistory, setWatchHistory] = useState<CmsWatchEntry[]>(() =>
    source ? listCmsWatchHistory(source.id) : [],
  )
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    source ? listCmsSearchHistory(source.id) : [],
  )

  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const sheetTitleId = useId()

  const profile = state.page?.profile ?? (source ? catalogProfileFor(source) : undefined)
  const capabilities = state.page?.capabilities
  const searchCapability = capabilities ?? profile
  const rootNavigation = profile?.categories.find(link => link.url === source?.url)
  const loadedUrl = state.page?.url ?? selectedUrl
  const activePrimaryUrl = state.page?.navigation?.activePrimaryUrl ?? loadedUrl
  const childGroups = state.page?.navigation?.groups ?? []
  const fwInfo = useMemo(
    () => getSiteFrameworkInfo(source?.frameworkHint?.framework ?? profile?.engine),
    [source?.frameworkHint?.framework, profile?.engine],
  )
  const usePosterAspect = useMemo(() => {
    if (fwInfo.isVideo) return true
    const articles = state.page?.articles
    if (!articles?.length) return false
    return articles.some((a) => isLikelyVideoArticle(a, false))
  }, [fwInfo.isVideo, state.page?.articles])
  const brandName = useMemo(() => formatSiteBrandName(source), [source])

  useEffect(() => {
    if (!source?.id) return
    const syncWatch = () => setWatchHistory(listCmsWatchHistory(source.id))
    window.addEventListener(CMS_WATCH_UPDATED_EVENT, syncWatch)
    return () => window.removeEventListener(CMS_WATCH_UPDATED_EVENT, syncWatch)
  }, [source?.id])

  // 硬件返回键拦截：如果站点切换抽屉打开，优先关闭抽屉
  useHardwareBackLayer(siteSheetOpen, () => {
    setSiteSheetOpen(false)
    return true
  })

  useEffect(() => {
    setQuery('')
    setSubmittedQuery('')
    setSearchActive(false)
    setSearchOpen(false)
    setSelectedUrl(source?.url ?? '')
    setWatchHistory(source ? listCmsWatchHistory(source.id) : [])
    setSearchHistory(source ? listCmsSearchHistory(source.id) : [])
    if (source) {
      void session?.open({ method: 'GET', url: source.url })
    }
  }, [session, source])

  const openUrl = (url: string) => {
    setSelectedUrl(url)
    setQuery('')
    setSubmittedQuery('')
    setSearchActive(false)
    void session?.open({ method: 'GET', url })
    containerRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
  }

  const handleSelectSite = (siteId: string) => {
    if (siteId === source?.id) {
      openUrl(source.url)
    } else {
      setSelectedId(siteId)
      onSelectSite?.(siteId)
    }
    setSiteSheetOpen(false)
  }

  const handleSearch = (overrideQuery?: string) => {
    const trimmed = (overrideQuery ?? query).trim()
    if (!trimmed || !searchCapability || state.loading) return
    const request = catalogSearchRequest(searchCapability, trimmed)
    if (request) {
      setQuery(trimmed)
      setSubmittedQuery(trimmed)
      setSearchActive(true)
      if (source) {
        recordCmsSearchQuery(source.id, trimmed)
        setSearchHistory(listCmsSearchHistory(source.id))
      }
      void session?.open(request)
      containerRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
    }
  }

  const handleOpenArticle = (article: Article, isVideo: boolean) => {
    if (isVideo && source) {
      recordCmsWatch({
        sourceId: source.id,
        originUrl: article.originUrl,
        title: parseArticlePosterMeta(article.title).cleanTitle,
        image: article.image,
      })
      setWatchHistory(listCmsWatchHistory(source.id))
    }
    onOpen(article)
  }

  const handleResumeWatch = (entry: CmsWatchEntry) => {
    if (!source) return
    const targetUrl = entry.episodeUrl || entry.originUrl
    const title = entry.episodeTitle ? `${entry.title} · ${entry.episodeTitle}` : entry.title
    const article: Article = {
      id: `${source.id}:${targetUrl}`,
      sourceId: source.id,
      sourceName: source.name,
      sourceLabel: source.label,
      sourceGroup: source.group,
      title,
      summary: entry.episodeTitle ? `继续观看 ${entry.episodeTitle}` : entry.title,
      publishedAt: entry.updatedAt || Date.now(),
      hasRealDate: false,
      originUrl: targetUrl,
      image: entry.image,
      contentType: 'video',
    }
    onOpen(article)
  }

  const handleRefresh = async () => {
    if (refreshing || state.loading) return
    setRefreshing(true)
    try {
      if (state.request) {
        await session?.retry()
      } else if (source) {
        await session?.open({ method: 'GET', url: selectedUrl || source.url })
      }
    } finally {
      setRefreshing(false)
    }
  }

  const handleOpenOriginal = () => {
    const url = state.page?.url || selectedUrl || source?.url
    if (url) openContentLink(url)
  }

  const handlePageChange = (type: 'prev' | 'next') => {
    if (type === 'prev') {
      session?.previous()
    } else {
      void session?.next()
    }
    containerRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' })
  }

  if (!source) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-paper/5 text-paper-muted">
          <Layers3 size={28} strokeWidth={1.5} />
        </div>
        <p className="mt-4 font-display text-[16px] font-semibold text-paper">暂无已识别的 CMS 站点</p>
        <p className="mt-2 max-w-sm text-[12px] leading-relaxed text-paper-muted">
          请在自定义订阅中添加支持的网站列表或栏目地址，系统将自动识别为独立站点空间。
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {onManageSites && (
            <button
              type="button"
              onClick={onManageSites}
              className="inline-flex items-center gap-1.5 rounded-full bg-cinnabar px-5 py-2.5 text-[12px] font-medium text-white shadow-xs transition-opacity hover:opacity-90 active:scale-95"
            >
              <Plus size={14} />
              添加自定义源
            </button>
          )}
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="查看 CMS 站点说明"
            className="inline-flex items-center gap-1.5 rounded-full border border-haze/90 bg-ink-raised px-4 py-2.5 text-[12px] font-medium text-paper-muted transition-colors hover:border-cinnabar/50 hover:text-cinnabar-fg active:scale-95"
          >
            <CircleAlert size={14} strokeWidth={1.8} className="text-cinnabar-fg" />
            支持哪些站点？
          </button>
        </div>
        <CmsHelpDialog
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          onAddCms={onManageSites}
        />
      </div>
    )
  }

  return (
    <div ref={containerRef} className="editorial-site-screen relative h-full overflow-y-auto overscroll-contain bg-ink text-paper">
      {/* 沉浸式紧凑顶部 Header（无巨大空白，极简优雅原生质感） */}
      <header className="sticky top-0 z-20 border-b border-haze/40 bg-ink/95 backdrop-blur-xl transition-colors">
        {/* 第一行：紧凑主导航栏 */}
        <div className="page-x flex items-center justify-between gap-2 py-1.5 sm:py-2">
          {/* 左侧：返回首页 */}
          <div className="flex shrink-0 items-center">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="返回"
                className="inline-flex size-8.5 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-paper/8 hover:text-paper active:scale-95"
              >
                <ArrowLeft size={18} strokeWidth={2} />
              </button>
            )}
          </div>

          {/* 居中：核心站点切换器标题（点击呼出切换抽屉） */}
          <div className="flex min-w-0 flex-1 items-center justify-center">
            <button
              type="button"
              onClick={() => setSiteSheetOpen(true)}
              aria-haspopup="dialog"
              aria-label={`当前站点：${brandName}，点击切换站点`}
              className="group inline-flex max-w-[200px] sm:max-w-xs items-center gap-1.5 rounded-full px-2.5 py-1 text-center transition-colors hover:bg-paper/6 active:scale-95"
            >
              <span className="truncate font-display text-[15.5px] font-semibold text-paper group-hover:text-cinnabar-fg transition-colors">
                {brandName}
              </span>
              <ChevronDown
                size={13}
                className="shrink-0 text-paper-muted transition-transform group-hover:translate-y-0.5"
              />
            </button>
          </div>

          {/* 右侧：功能按钮（搜索 / 视图 / 刷新 / 外链） */}
          <div className="flex shrink-0 items-center gap-0.5">
            {searchCapability?.search && (
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((prev) => !prev)
                  if (!searchOpen) {
                    setTimeout(() => searchInputRef.current?.focus?.(), 80)
                  }
                }}
                aria-label="展开搜索"
                className={`inline-flex size-8.5 items-center justify-center rounded-full transition-colors active:scale-95 ${
                  searchOpen || searchActive
                    ? 'bg-cinnabar/15 text-cinnabar-fg'
                    : 'text-paper-muted hover:bg-paper/8 hover:text-paper'
                }`}
              >
                <Search size={16} strokeWidth={1.8} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))}
              aria-label={viewMode === 'grid' ? '切换为列表视图' : '切换为网格海报'}
              title={viewMode === 'grid' ? '切换为列表' : '切换为网格'}
              className="inline-flex size-8.5 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-paper/8 hover:text-paper active:scale-95"
            >
              {viewMode === 'grid' ? <List size={16} /> : <LayoutGrid size={16} />}
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              aria-label="刷新目录"
              disabled={state.loading || refreshing}
              className="inline-flex size-8.5 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-paper/8 hover:text-paper disabled:opacity-40 active:scale-95"
            >
              <RotateCw size={15} className={refreshing || state.loading ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={handleOpenOriginal}
              aria-label="在浏览器中打开"
              title="在浏览器中打开"
              className="hidden size-8.5 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-paper/8 hover:text-paper sm:inline-flex active:scale-95"
            >
              <ExternalLink size={15} />
            </button>
          </div>
        </div>

        {/* 展开搜索栏（按需显隐，不占用常态垂直高度） */}
        {(searchOpen || searchActive) && searchCapability?.search && (
          <div className="page-x pb-2 pt-0.5 transition-all">
            <form
              className="relative flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                handleSearch()
              }}
            >
              <div className="relative flex flex-1 items-center">
                <Search
                  size={14}
                  className="absolute left-3 text-paper-faint pointer-events-none"
                />
                <input
                  ref={searchInputRef}
                  aria-label="站内搜索"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`在 ${brandName} 中搜索...`}
                  className="w-full rounded-xl border border-haze/80 bg-ink-raised py-2 pl-8.5 pr-8 text-[13px] text-paper placeholder:text-paper-faint outline-none transition-all focus:border-cinnabar/60"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="清除输入"
                    className="absolute right-2.5 flex size-5 items-center justify-center rounded-full bg-paper/10 text-paper-muted hover:text-paper"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={!query.trim() || state.loading}
                className="shrink-0 rounded-xl bg-cinnabar px-4 py-2 text-[12.5px] font-semibold text-white shadow-xs transition-opacity disabled:opacity-40 active:scale-95"
              >
                搜索
              </button>
            </form>

            {/* 本地最近搜索记录（点击一键复搜） */}
            {!searchActive && searchHistory.length > 0 && (
              <div className="mt-2 flex items-center gap-1.5 overflow-x-auto scroll-hidden">
                <Clock size={11.5} className="shrink-0 text-paper-faint" />
                {searchHistory.slice(0, 8).map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => handleSearch(term)}
                    className="shrink-0 rounded-full border border-haze/60 bg-ink-raised px-2.5 py-0.5 text-[11px] text-paper-muted transition-colors hover:border-cinnabar/45 hover:text-paper active:scale-95"
                  >
                    {term}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="清空搜索历史"
                  onClick={() => {
                    clearCmsSearchHistory(source.id)
                    setSearchHistory([])
                  }}
                  className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] text-paper-faint hover:text-paper-muted"
                >
                  <Trash2 size={11} />
                  清空
                </button>
              </div>
            )}

            {/* 搜索激活提示与重置按钮 */}
            {searchActive && (
              <div className="mt-1.5 flex items-center justify-between rounded-lg bg-ink-raised px-2.5 py-1.5 border border-haze/70 text-[11.5px]">
                <span className="truncate text-paper-muted">
                  搜索：<span className="font-semibold text-paper">“{submittedQuery || query}”</span>
                  {state.page && !state.loading && (
                    <span className="ml-1.5 text-paper-faint tabular-nums">· {state.page.articles.length} 条</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => openUrl(selectedUrl || source.url)}
                  className="shrink-0 font-medium text-cinnabar-fg hover:underline"
                >
                  清除搜索
                </button>
              </div>
            )}
          </div>
        )}

        {/* 主分类：统一选中指示线，消除荧光实心块与换行。 */}
        {!!profile?.categories.length && (
          <nav aria-label="全站导航" className="editorial-cms-main-nav page-x flex gap-3 overflow-x-auto scroll-hidden">
            <button
              type="button"
              onClick={() => openUrl(source.url)}
              aria-current={loadedUrl === source.url && !searchActive ? 'page' : undefined}
              className="editorial-cms-nav-tab shrink-0"
            >
              {rootNavigation?.title || '全部'}
            </button>
            {profile.categories.filter(link => link.url !== source.url).map((link) => {
              const active = activePrimaryUrl === link.url && !searchActive
              return (
                <button
                  key={link.url}
                  type="button"
                  onClick={() => openUrl(link.url)}
                  aria-current={active ? 'page' : undefined}
                  className="editorial-cms-nav-tab shrink-0"
                >
                  {link.title}
                </button>
              )
            })}
          </nav>
        )}

        {/* Child navigation is scoped to this response, never merged into the site menu. */}
        {!searchActive && childGroups.map((group, index) => (
          <nav
            key={`${group.parentUrl || loadedUrl}:${index}`}
            aria-label={`${group.title}子栏目`}
            className="page-x flex items-center gap-1.5 overflow-x-auto scroll-hidden border-t border-haze/30 py-2"
          >
            {group.links.map(link => {
              const active = (group.activeUrl || loadedUrl) === link.url
              return (
                <button
                  key={link.url}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => openUrl(link.url)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors active:scale-95 ${active ? 'bg-cinnabar/12 text-cinnabar-fg' : 'text-paper-muted hover:bg-paper/6 hover:text-paper'}`}
                >{link.title}</button>
              )
            })}
          </nav>
        ))}

        {capabilities && (
          <CatalogControls
            key={source.id}
            capabilities={capabilities}
            loading={state.loading}
            onChoose={(controlId, choiceId) => { void session?.choose(controlId, choiceId) }}
            onOpenOriginal={handleOpenOriginal}
          />
        )}
      </header>

      {/* 主体内容网格/列表 */}
      <main className="page-x space-y-3 pt-3 pb-8">
        {/* 继续观看横滑条（仅首页非搜索态展示，本机记录） */}
        {!searchActive && loadedUrl === source.url && watchHistory.length > 0 && (
          <section aria-label="继续观看" className="space-y-2 pb-1">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-1.5 font-display text-[13.5px] font-semibold text-paper">
                <Play size={12.5} fill="currentColor" className="text-cinnabar-fg" />
                继续观看
              </h2>
              <button
                type="button"
                onClick={() => {
                  clearCmsWatchHistory(source.id)
                  setWatchHistory([])
                }}
                className="text-[11px] text-paper-faint transition-colors hover:text-paper-muted"
              >
                清空
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto scroll-hidden pb-0.5">
              {watchHistory.slice(0, 8).map((entry) => (
                <button
                  key={entry.originUrl}
                  type="button"
                  onClick={() => handleResumeWatch(entry)}
                  className="group flex w-[84px] sm:w-[96px] shrink-0 flex-col text-left transition-transform active:scale-[0.97]"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-haze/55 bg-ink-raised">
                    {entry.image ? (
                      <InkImage
                        src={entry.image}
                        alt=""
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-paper/5 text-paper-faint">
                        <Film size={15} strokeWidth={1.5} />
                      </div>
                    )}
                    <span className="absolute right-1.5 bottom-1.5 flex size-5 items-center justify-center rounded-full bg-black/72 text-white backdrop-blur-xs">
                      <Play size={9.5} fill="currentColor" />
                    </span>
                    {entry.episodeTitle && (
                      <span className="absolute bottom-1.5 left-1.5 max-w-[60%] truncate rounded bg-black/75 px-1 py-0.5 font-mono text-[8.5px] font-medium leading-none text-white backdrop-blur-xs">
                        {entry.episodeTitle}
                      </span>
                    )}
                  </div>
                  <span className="mt-1 line-clamp-1 px-0.5 text-[11px] font-medium text-paper group-hover:text-cinnabar-fg">
                    {entry.title}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 错误提示横幅 */}
        {state.error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-cinnabar/30 bg-cinnabar/8 p-3.5 text-[12.5px] text-paper"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-cinnabar-fg">访问站点遇到异常</p>
              <p className="mt-0.5 truncate text-paper-muted">{state.error}</p>
            </div>
            <button
              type="button"
              onClick={() => void session?.retry()}
              className="shrink-0 rounded-xl bg-cinnabar px-3.5 py-1.5 text-[12px] font-medium text-white shadow-xs active:scale-95"
            >
              重试
            </button>
          </div>
        )}

        {/* 截断条目提醒 */}
        {state.page?.truncated && (
          <div className="flex items-center gap-1.5 rounded-xl border border-haze/40 bg-paper/4 px-3 py-1.5 text-[11px] text-paper-muted">
            <Sparkles size={13} className="text-amber-500" />
            <span>本页条目较多，已呈现前 200 项精选结果</span>
          </div>
        )}

        {/* 骨架屏加载态：杜绝简陋白屏与小菊花 */}
        {state.loading && (!state.page?.articles || state.page.articles.length === 0) && (
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-3 gap-2 sm:gap-2.5 md:grid-cols-4 lg:grid-cols-6'
                : 'space-y-2'
            }
          >
            {Array.from({ length: 9 }).map((_, i) => (
              <div
                key={i}
                className="animate-pulse overflow-hidden rounded-xl border border-haze/40 bg-ink-raised"
              >
                <div
                  className={`w-full bg-paper/8 ${
                    viewMode === 'grid'
                      ? fwInfo.isVideo
                        ? 'aspect-[3/4]'
                        : 'aspect-[16/10]'
                      : 'h-22'
                  }`}
                />
                <div className="p-2 space-y-1.5">
                  <div className="h-3 w-4/5 rounded bg-paper/10" />
                  <div className="h-2.5 w-1/2 rounded bg-paper/6" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 真实条目卡片渲染 */}
        {state.page && state.page.articles.length > 0 && (
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-3 gap-2 sm:gap-2.5 md:grid-cols-4 lg:grid-cols-6'
                : 'space-y-2'
            }
          >
            {state.page.articles.map((article) => {
              const isRead = readIds.has(article.id)
              const isVideo = usePosterAspect || isLikelyVideoArticle(article, fwInfo.isVideo)
              const posterMeta = parseArticlePosterMeta(article.title)
              const itemMeta = state.page?.itemMetadata?.[article.originUrl]
              const cardBadge = itemMeta?.badge || posterMeta.badge
              const officialPlay = Boolean(cmsOfficialPlaybackUrl(article.sourceId, article.originUrl))
              const scoreLabel = itemMeta?.score != null && itemMeta.score > 0 ? itemMeta.score.toFixed(1) : undefined
              const specialBadge = officialPlay ? '原站播放' : itemMeta?.entityType === 'person' ? '人物' : undefined
              const metaLine = [posterMeta.year, scoreLabel ? `★ ${scoreLabel}` : '', specialBadge].filter(Boolean).join(' · ')
              const listBadge = specialBadge ?? (isVideo ? undefined : itemMeta?.entityType === 'article' ? '文章' : undefined)

              if (viewMode === 'list') {
                return (
                  <button
                    key={article.id}
                    type="button"
                    onClick={() => handleOpenArticle(article, isVideo)}
                    className="group relative flex w-full items-start gap-3 overflow-hidden rounded-xl border border-haze/50 bg-ink-raised p-2.5 text-left transition-all hover:border-cinnabar/40 active:scale-[0.99]"
                  >
                    {/* 左侧封面小图 (3:4 海报比例) */}
                    <div className="relative h-21 w-15.5 shrink-0 overflow-hidden rounded-lg bg-paper/6 sm:h-25 sm:w-18.5">
                      {article.image ? (
                        <InkImage
                          src={article.image}
                          alt=""
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-paper/5 text-paper-faint">
                          {isVideo ? <Film size={16} strokeWidth={1.5} /> : <Layers3 size={16} strokeWidth={1.5} />}
                        </div>
                      )}
                      {cardBadge && (
                        <span className="absolute top-1 left-1 max-w-[85%] truncate rounded bg-black/75 px-1 py-0.2 font-mono text-[8.5px] font-medium text-white">
                          {cardBadge}
                        </span>
                      )}
                    </div>

                    {/* 右侧详细文字信息与实质内容 */}
                    <div className="min-w-0 flex-1 flex flex-col justify-between self-stretch py-0.5">
                      <div>
                        <h3
                          className={`line-clamp-2 text-[13.5px] font-semibold leading-snug transition-colors group-hover:text-cinnabar-fg ${
                            isRead ? 'text-paper-faint' : 'text-paper'
                          }`}
                        >
                          {itemMeta?.rank != null && <span className="mr-1.5 font-mono text-cinnabar-fg tabular-nums" aria-label={`排名 ${itemMeta.rank}`}>{itemMeta.rank}.</span>}
                          {posterMeta.cleanTitle}
                        </h3>
                        {article.summary && article.summary !== article.title && (
                          <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-paper-muted">
                            {article.summary}
                          </p>
                        )}
                      </div>

                      {(posterMeta.year || scoreLabel || listBadge || isRead) && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-paper-faint">
                          {posterMeta.year && (
                            <span className="rounded bg-paper/6 px-1.5 py-0.2 font-mono text-[9.5px] text-paper-muted tabular-nums">
                              {posterMeta.year}
                            </span>
                          )}
                          {scoreLabel && (
                            <span className="rounded bg-cinnabar/10 px-1.5 py-0.2 font-mono text-[9.5px] font-medium text-cinnabar-fg tabular-nums">
                              ★ {scoreLabel}
                            </span>
                          )}
                          {listBadge && (
                            <span className="rounded bg-paper/6 px-1.5 py-0.2 text-[9.5px] text-paper-muted">
                              {listBadge}
                            </span>
                          )}
                          {isRead && <span className="ml-auto text-[9.5px] text-paper-faint">已读</span>}
                        </div>
                      )}
                    </div>
                  </button>
                )
              }

              // 网格海报视图 (3列紧凑布局，清爽无冗余角标)
              return (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => handleOpenArticle(article, isVideo)}
                  className="group relative flex flex-col overflow-hidden rounded-xl bg-transparent text-left transition-transform active:scale-[0.98]"
                >
                  {/* 海报封面容器 */}
                  <div
                    className={`relative w-full overflow-hidden rounded-xl border border-haze/50 bg-ink-raised ${
                      isVideo ? 'aspect-[3/4]' : 'aspect-[4/3]'
                    }`}
                  >
                    {article.image ? (
                      <InkImage
                        src={article.image}
                        alt=""
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      /* 缺省海报柔和占位 */
                      <div className="relative flex h-full w-full flex-col items-center justify-center bg-paper/5 p-2 text-center">
                        <div className="flex size-7 items-center justify-center rounded-lg bg-paper/7 text-paper-faint">
                          {isVideo ? <Film size={14} strokeWidth={1.7} /> : <Layers3 size={14} strokeWidth={1.7} />}
                        </div>
                        <span className="mt-1.5 font-mono text-[8.5px] font-medium uppercase tracking-wider text-paper-faint line-clamp-1">
                          {brandName}
                        </span>
                      </div>
                    )}

                    {/* 封面左上角：排名或画质/集数/状态角标 */}
                    {itemMeta?.rank != null ? (
                      <span
                        aria-label={`排名 ${itemMeta.rank}`}
                        className={`absolute top-1.5 left-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded px-1 font-mono text-[9.5px] font-bold tabular-nums shadow-xs ${
                          itemMeta.rank <= 3
                            ? 'bg-cinnabar text-white'
                            : 'bg-black/70 text-white'
                        }`}
                      >
                        {itemMeta.rank}
                      </span>
                    ) : cardBadge ? (
                      <span className="absolute top-1.5 left-1.5 max-w-[74%] truncate rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium leading-none text-white backdrop-blur-xs">
                        {cardBadge}
                      </span>
                    ) : null}

                    {/* 封面右上角：评分或年份微标 */}
                    {scoreLabel ? (
                      <span className="absolute top-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold leading-none text-amber-300 tabular-nums backdrop-blur-xs">
                        {scoreLabel}
                      </span>
                    ) : posterMeta.year ? (
                      <span className="absolute top-1.5 right-1.5 rounded bg-black/68 px-1.5 py-0.5 font-mono text-[9px] font-medium leading-none text-white/95 tabular-nums backdrop-blur-xs">
                        {posterMeta.year}
                      </span>
                    ) : null}
                  </div>

                  {/* 标题与极简元数据（无重复「影视」标签） */}
                  <div className="px-0.5 pt-1.5 pb-0.5">
                    <h3
                      className={`line-clamp-2 text-[12px] font-medium leading-[1.32] transition-colors group-hover:text-cinnabar-fg ${
                        isRead ? 'text-paper-faint' : 'text-paper'
                      }`}
                      title={article.title}
                    >
                      {posterMeta.cleanTitle}
                    </h3>
                    {(metaLine || isRead) && (
                      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-paper-faint">
                        <span className="truncate tabular-nums">{metaLine}</span>
                        {isRead && <span className="shrink-0">已读</span>}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {/* 空数据提示 */}
        {!state.loading && !state.error && (!state.page?.articles || state.page.articles.length === 0) && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-paper/5 text-paper-muted">
              <Layers3 size={24} strokeWidth={1.5} />
            </div>
            <p className="mt-4 font-display text-[15px] font-semibold text-paper">{state.page?.kind === 'navigation' ? '请选择子栏目' : '当前栏目暂无内容'}</p>
            <p className="mt-1 text-[11px] text-paper-faint">{state.page?.kind === 'navigation' ? '从上方子栏目进入内容列表' : '请尝试选择其他栏目或进行搜索'}</p>
            <button
              type="button"
              onClick={() => openUrl(source.url)}
              className="mt-4 rounded-xl border border-haze bg-paper/5 px-4 py-1.5 text-[12px] text-paper transition-colors hover:border-cinnabar/40"
            >
              返回站点主页
            </button>
          </div>
        )}
        {/* 原生流式底部分页控制器（自然跟随在列表末尾，舒展大方，绝无遮挡） */}
        {state.page && state.page.kind !== 'navigation' && (
          <div className="flex items-center justify-center gap-3 pt-6 pb-10">
            <button
              type="button"
              disabled={state.loading || state.index <= 0}
              onClick={() => handlePageChange('prev')}
              className="inline-flex items-center gap-1.5 rounded-full border border-haze/80 bg-ink-raised px-4 py-2 text-[12px] font-medium text-paper transition-all hover:border-cinnabar/40 disabled:opacity-30 active:scale-95"
            >
              <ChevronLeft size={15} />
              <span className="whitespace-nowrap">上一页</span>
            </button>

            <span className="rounded-full bg-paper/6 px-4 py-1.5 font-mono text-[12px] font-medium text-paper whitespace-nowrap">
              第 {state.index + 1} 页
            </span>

            <button
              type="button"
              disabled={state.loading || (state.exhausted && !state.history[state.index + 1])}
              onClick={() => handlePageChange('next')}
              className="inline-flex items-center gap-1.5 rounded-full border border-haze/80 bg-ink-raised px-4 py-2 text-[12px] font-medium text-paper transition-all hover:border-cinnabar/40 disabled:opacity-30 active:scale-95"
            >
              <span className="whitespace-nowrap">下一页</span>
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </main>

      {/* 快捷切换站点底栏抽屉 (Site Switcher Bottom Sheet / Dialog) */}
      {siteSheetOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-end justify-center md:items-center p-0 md:p-6"
            role="presentation"
          >
            {/* 遮罩 */}
            <button
              type="button"
              aria-label="关闭站点切换"
              className="absolute inset-0 bg-black/60 transition-opacity"
              onClick={() => setSiteSheetOpen(false)}
            />

            {/* 抽屉卡片主体 */}
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={sheetTitleId}
              className="preset-switcher-sheet relative z-10 flex max-h-[min(88vh,680px)] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl md:rounded-2xl border border-haze/90 bg-ink-raised shadow-lg"
              style={{
                paddingBottom: 'calc(var(--sab, 0px) + 14px)',
              }}
            >
              {/* 顶部把手指示器 */}
              <div className="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden" aria-hidden>
                <span className="h-1 w-10 rounded-full bg-haze" />
              </div>

              {/* 头部标题与管理入口 */}
              <div className="page-x flex shrink-0 items-center justify-between gap-3 border-b border-haze/50 pt-3 pb-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-cinnabar/15 text-cinnabar-fg">
                    <Layers3 size={16} />
                  </div>
                  <div className="min-w-0">
                    <h2 id={sheetTitleId} className="font-display text-[18px] font-semibold leading-none text-paper">
                      切换 CMS 站点
                    </h2>
                    <p className="mt-1 truncate text-[11px] text-paper-faint">
                      当前：<span className="font-medium text-cinnabar-fg">{brandName}</span> · 共 {sites.length} 个站点
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="查看 CMS 站点说明"
                    title="CMS 站点使用说明与支持类型"
                    onClick={() => setHelpOpen(true)}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-haze/90 bg-ink text-paper-muted transition-colors hover:border-cinnabar/60 hover:text-cinnabar-fg"
                  >
                    <CircleAlert size={14} strokeWidth={1.8} className="text-cinnabar-fg" />
                  </button>
                  {onManageSites && (
                    <button
                      type="button"
                      onClick={() => {
                        setSiteSheetOpen(false)
                        onManageSites()
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-haze/90 bg-ink px-3 py-1.5 font-mono text-[11px] font-medium text-paper-muted transition-colors hover:border-cinnabar/60 hover:text-cinnabar-fg"
                    >
                      <Plus size={13} strokeWidth={1.8} />
                      管理站点
                    </button>
                  )}
                </div>
              </div>

              {/* 站点卡片 2 列网格 */}
              <div className="scroll-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-2.5 sm:px-5 sm:py-3">
                <ul className="grid grid-cols-2 gap-1.5 sm:gap-2">
                  {sites.map(({ source: site, hint }) => {
                    const active = site.id === source.id
                    const framework = hint?.framework ?? site.frameworkHint?.framework ?? site.catalogProfile?.engine
                    return (
                      <CmsGridCard
                        key={site.id}
                        site={{
                          id: site.id,
                          name: site.name,
                          url: site.url,
                          framework,
                        }}
                        active={active}
                        onPick={() => handleSelectSite(site.id)}
                      />
                    )
                  })}
                </ul>
              </div>

              {/* 底部新增引导 */}
              {onManageSites && (
                <div className="shrink-0 border-t border-haze/40 p-3 sm:px-5">
                  <button
                    type="button"
                    onClick={() => {
                      setSiteSheetOpen(false)
                      onManageSites()
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-haze/90 bg-ink/30 px-3 py-2 text-[11.5px] font-medium text-paper-muted transition-colors hover:border-cinnabar/50 hover:text-paper active:scale-[0.99]"
                  >
                    <Plus size={13} strokeWidth={2} />
                    添加更多 CMS 站点
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
      <CmsHelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onAddCms={onManageSites}
      />
    </div>
  )
})
