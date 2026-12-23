import { memo, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Film,
  Play,
  Sparkles,
} from 'lucide-react'
import type { CatalogDetailPayload } from '../lib/resolveBody'
import type { CatalogEpisode } from '../features/catalogEngine/episodes'
import type { CatalogItem } from '../features/catalogEngine/types'
import { getCmsWatchEntry, type CmsWatchEntry } from '../features/siteCatalog/watchHistory'
import { InkImage } from './InkImage'

interface CmsCinemaDetailPanelProps {
  detail: CatalogDetailPayload
  currentUrl?: string
  fallbackTitle: string
  fallbackPoster?: string
  onOpenEpisode: (episode: CatalogEpisode, groupName: string) => void
  onOpenRelatedItem: (item: CatalogItem) => void
  onOpenOriginal?: () => void
}

const COLLAPSED_EPISODE_LIMIT = 24
const EMPTY_EPISODES: CatalogEpisode[] = []

function normalizeCompareUrl(url?: string): string {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}${parsed.search}`.replace(/\/$/, '')
  } catch {
    return url.trim().replace(/\/$/, '')
  }
}

export const CmsCinemaDetailPanel = memo(function CmsCinemaDetailPanel({
  detail,
  currentUrl,
  fallbackTitle,
  fallbackPoster,
  onOpenEpisode,
  onOpenRelatedItem,
  onOpenOriginal,
}: CmsCinemaDetailPanelProps) {
  const { meta, episodes, related, pageUrl } = detail
  const title = meta.title || fallbackTitle
  const poster = meta.poster || fallbackPoster
  const normalizedCurrent = normalizeCompareUrl(currentUrl || pageUrl)

  const watchEntry: CmsWatchEntry | undefined = useMemo(
    () => getCmsWatchEntry(currentUrl || pageUrl) || getCmsWatchEntry(pageUrl),
    [currentUrl, pageUrl],
  )
  const normalizedWatchedEp = normalizeCompareUrl(watchEntry?.episodeUrl)
  const watchedUrlSet = useMemo(() => {
    const set = new Set<string>()
    if (normalizedWatchedEp) set.add(normalizedWatchedEp)
    for (const u of watchEntry?.watchedUrls ?? []) {
      const norm = normalizeCompareUrl(u)
      if (norm) set.add(norm)
    }
    return set
  }, [normalizedWatchedEp, watchEntry?.watchedUrls])

  // Locate which playlist line contains the current URL (or last watched episode).
  const initialLineIndex = useMemo(() => {
    if (!episodes.length) return 0
    if (normalizedCurrent) {
      const idx = episodes.findIndex((g) =>
        g.episodes.some((ep) => normalizeCompareUrl(ep.url) === normalizedCurrent),
      )
      if (idx >= 0) return idx
    }
    if (normalizedWatchedEp) {
      const idx = episodes.findIndex((g) =>
        g.episodes.some((ep) => normalizeCompareUrl(ep.url) === normalizedWatchedEp),
      )
      if (idx >= 0) return idx
    }
    return 0
  }, [episodes, normalizedCurrent, normalizedWatchedEp])

  const [activeLineIdx, setActiveLineIdx] = useState(initialLineIndex)
  const [reversed, setReversed] = useState(false)
  const [episodesExpanded, setEpisodesExpanded] = useState(false)
  const [synopsisExpanded, setSynopsisExpanded] = useState(false)

  useEffect(() => {
    setActiveLineIdx(initialLineIndex)
    setEpisodesExpanded(false)
    setSynopsisExpanded(false)
  }, [initialLineIndex, pageUrl])

  const activeGroup = episodes[activeLineIdx] ?? episodes[0]
  const rawEpisodes = activeGroup?.episodes ?? EMPTY_EPISODES

  const currentEpIndex = useMemo(() => {
    if (!normalizedCurrent || !rawEpisodes.length) return -1
    return rawEpisodes.findIndex((ep) => normalizeCompareUrl(ep.url) === normalizedCurrent)
  }, [rawEpisodes, normalizedCurrent])

  const prevEpisode = currentEpIndex > 0 ? rawEpisodes[currentEpIndex - 1] : undefined
  const nextEpisode =
    currentEpIndex >= 0 && currentEpIndex < rawEpisodes.length - 1
      ? rawEpisodes[currentEpIndex + 1]
      : undefined

  const resumeEpisode = useMemo(() => {
    if (!normalizedWatchedEp || !rawEpisodes.length) return undefined
    return rawEpisodes.find((ep) => normalizeCompareUrl(ep.url) === normalizedWatchedEp)
  }, [rawEpisodes, normalizedWatchedEp])

  const firstEpisode = rawEpisodes[0]

  const orderedEpisodes = useMemo(
    () => (reversed ? [...rawEpisodes].reverse() : rawEpisodes),
    [rawEpisodes, reversed],
  )

  const needsEpisodeCollapse = orderedEpisodes.length > COLLAPSED_EPISODE_LIMIT && !episodesExpanded
  const visibleEpisodes = useMemo(() => {
    if (!needsEpisodeCollapse) return orderedEpisodes
    return orderedEpisodes.slice(0, COLLAPSED_EPISODE_LIMIT)
  }, [orderedEpisodes, needsEpisodeCollapse])

  const pills = useMemo(
    () => [meta.year, meta.area, meta.category, meta.language, meta.status].filter(Boolean) as string[],
    [meta.year, meta.area, meta.category, meta.language, meta.status],
  )

  const hasHeroInfo = Boolean(
    poster || meta.rating || pills.length > 0 || meta.director || meta.actors || meta.synopsis || episodes.length > 0,
  )

  const synopsisText = meta.synopsis?.trim()
  const isLongSynopsis = Boolean(synopsisText && synopsisText.length > 90)

  return (
    <div data-cms-cinema-panel className="space-y-5">
      {/* 1. 影视详情主卡片：海报 + 元数据 + 主操作 CTA */}
      {hasHeroInfo && (
        <section
          aria-label="影片详情"
          className="rounded-2xl border border-haze/70 bg-ink-raised/90 p-3.5 sm:p-4 shadow-xs"
        >
          <div className="flex items-start gap-3.5 sm:gap-4">
            {/* 左侧 3:4 竖版海报 */}
            {poster && (
              <div className="relative w-[88px] sm:w-[108px] shrink-0 overflow-hidden rounded-xl border border-haze/50 bg-paper/5 aspect-[3/4] shadow-xs">
                <InkImage
                  src={poster}
                  alt={title}
                  eager
                  className="h-full w-full object-cover"
                />
                {meta.rating && (
                  <span className="absolute top-1.5 right-1.5 rounded bg-black/78 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-amber-300 tabular-nums backdrop-blur-xs">
                    ★ {meta.rating}
                  </span>
                )}
              </div>
            )}

            {/* 右侧核心信息与主操作 */}
            <div className="min-w-0 flex-1 space-y-2.5">
              <div>
                <h2 className="font-display text-[17px] sm:text-[19px] font-bold leading-snug text-paper line-clamp-2">
                  {title}
                </h2>

                {(meta.rating && !poster) || pills.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {meta.rating && !poster && (
                      <span className="inline-flex items-center rounded-md bg-cinnabar/12 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cinnabar-fg tabular-nums">
                        ★ {meta.rating}
                      </span>
                    )}
                    {pills.map((pill) => (
                      <span
                        key={pill}
                        className="inline-flex items-center rounded-md bg-paper/6 px-2 py-0.5 text-[11px] leading-4 text-paper-muted"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* 演职员摘要 */}
              {(meta.director || meta.actors) && (
                <div className="space-y-1 text-[12px] leading-snug text-paper-muted">
                  {meta.director && (
                    <p className="truncate">
                      <span className="text-paper-faint">导演：</span>
                      <span className="text-paper">{meta.director}</span>
                    </p>
                  )}
                  {meta.actors && (
                    <p className={synopsisExpanded ? '' : 'line-clamp-2'}>
                      <span className="text-paper-faint">主演：</span>
                      <span className="text-paper">{meta.actors}</span>
                    </p>
                  )}
                </div>
              )}

              {/* 主操作 CTA 栏 */}
              {(firstEpisode || onOpenOriginal) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {currentEpIndex >= 0 ? (
                    <>
                      <button
                        type="button"
                        disabled={!prevEpisode}
                        onClick={() => prevEpisode && activeGroup && onOpenEpisode(prevEpisode, activeGroup.name)}
                        className="inline-flex items-center gap-1 rounded-full border border-haze/80 bg-ink px-3 py-1.5 text-[12px] font-medium text-paper transition-colors hover:border-cinnabar/50 disabled:opacity-35 active:scale-95"
                      >
                        <ChevronLeft size={14} />
                        上一集
                      </button>
                      <button
                        type="button"
                        disabled={!nextEpisode}
                        onClick={() => nextEpisode && activeGroup && onOpenEpisode(nextEpisode, activeGroup.name)}
                        className="inline-flex items-center gap-1 rounded-full bg-cinnabar px-3.5 py-1.5 text-[12px] font-semibold text-white shadow-xs transition-opacity hover:opacity-92 disabled:opacity-35 active:scale-95"
                      >
                        下一集
                        <ChevronRight size={14} />
                      </button>
                    </>
                  ) : resumeEpisode && activeGroup ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenEpisode(resumeEpisode, activeGroup.name)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-cinnabar px-4 py-1.5 text-[12.5px] font-semibold text-white shadow-xs transition-opacity hover:opacity-92 active:scale-95"
                      >
                        <Play size={12.5} fill="currentColor" />
                        <span className="max-w-[140px] truncate">继续 · {resumeEpisode.title}</span>
                      </button>
                      {firstEpisode && firstEpisode.url !== resumeEpisode.url && (
                        <button
                          type="button"
                          onClick={() => onOpenEpisode(firstEpisode, activeGroup.name)}
                          className="inline-flex items-center gap-1 rounded-full border border-haze/80 bg-ink px-3 py-1.5 text-[12px] font-medium text-paper-muted transition-colors hover:border-cinnabar/45 hover:text-paper active:scale-95"
                        >
                          从头看
                        </button>
                      )}
                    </>
                  ) : firstEpisode && activeGroup ? (
                    <button
                      type="button"
                      onClick={() => onOpenEpisode(firstEpisode, activeGroup.name)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-cinnabar px-4 py-1.5 text-[12.5px] font-semibold text-white shadow-xs transition-opacity hover:opacity-92 active:scale-95"
                    >
                      <Play size={12.5} fill="currentColor" />
                      <span>立即播放</span>
                    </button>
                  ) : null}

                  {onOpenOriginal && (
                    <button
                      type="button"
                      onClick={onOpenOriginal}
                      className="inline-flex items-center gap-1 rounded-full border border-haze/75 bg-ink/80 px-3 py-1.5 text-[12px] font-medium text-paper-muted transition-colors hover:border-cinnabar/45 hover:text-paper active:scale-95"
                    >
                      <ExternalLink size={12.5} />
                      原站
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 剧情简介（可折叠展开） */}
          {synopsisText && (
            <div className="mt-3 border-t border-haze/45 pt-3">
              <p
                className={`text-[13px] leading-relaxed text-paper-muted ${
                  isLongSynopsis && !synopsisExpanded ? 'line-clamp-3' : ''
                }`}
              >
                {synopsisText}
              </p>
              {isLongSynopsis && (
                <button
                  type="button"
                  onClick={() => setSynopsisExpanded((v) => !v)}
                  className="mt-1 inline-flex items-center gap-0.5 text-[11.5px] font-medium text-cinnabar-fg hover:underline"
                >
                  {synopsisExpanded ? (
                    <>
                      收起简介 <ChevronUp size={13} />
                    </>
                  ) : (
                    <>
                      展开全文 <ChevronDown size={13} />
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. 交互式选集与线路切换器 */}
      {episodes.length > 0 && activeGroup && (
        <section aria-label="选集与线路" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="font-display text-[15px] font-semibold text-paper">选集</h3>
              <span className="font-mono text-[11px] text-paper-faint tabular-nums">
                共 {rawEpisodes.length} 集
              </span>
            </div>

            {rawEpisodes.length > 1 && (
              <button
                type="button"
                onClick={() => setReversed((v) => !v)}
                aria-label={reversed ? '切换为正序' : '切换为倒序'}
                className="inline-flex items-center gap-1 rounded-full border border-haze/70 bg-ink-raised px-2.5 py-1 text-[11.5px] font-medium text-paper-muted transition-colors hover:border-cinnabar/45 hover:text-paper active:scale-95"
              >
                <ArrowUpDown size={12} />
                {reversed ? '倒序' : '正序'}
              </button>
            )}
          </div>

          {/* 多线路 Tab 栏 */}
          {episodes.length > 1 && (
            <div
              role="tablist"
              aria-label="播放线路"
              className="flex items-center gap-1.5 overflow-x-auto scroll-hidden pb-0.5"
            >
              {episodes.map((group, idx) => {
                const selected = idx === activeLineIdx
                return (
                  <button
                    key={`${group.name}:${idx}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveLineIdx(idx)
                      setEpisodesExpanded(false)
                    }}
                    className={`shrink-0 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors active:scale-95 ${
                      selected
                        ? 'border-cinnabar/50 bg-cinnabar/12 text-cinnabar-fg'
                        : 'border-haze/60 bg-ink-raised text-paper-muted hover:text-paper'
                    }`}
                  >
                    {group.name}
                    <span className="ml-1 font-mono text-[10px] opacity-75 tabular-nums">
                      {group.episodes.length}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {/* 集数胶囊网格 */}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {visibleEpisodes.map((ep) => {
              const normUrl = normalizeCompareUrl(ep.url)
              const isCurrent = Boolean(normalizedCurrent && normUrl === normalizedCurrent)
              const isWatched = Boolean(!isCurrent && watchedUrlSet.has(normUrl))

              return (
                <button
                  key={ep.url}
                  type="button"
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => onOpenEpisode(ep, activeGroup.name)}
                  title={ep.title}
                  className={`relative flex min-h-9.5 items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[12.5px] font-medium transition-all active:scale-[0.97] ${
                    isCurrent
                      ? 'border-cinnabar/60 bg-cinnabar/14 text-cinnabar-fg font-semibold shadow-2xs'
                      : isWatched
                        ? 'border-cinnabar/30 bg-ink-raised text-paper hover:border-cinnabar/50'
                        : 'border-haze/65 bg-ink-raised text-paper hover:border-cinnabar/45 hover:text-cinnabar-fg'
                  }`}
                >
                  {isCurrent && <Play size={10.5} fill="currentColor" className="shrink-0" />}
                  <span className="truncate">{ep.title}</span>
                  {isWatched && (
                    <span
                      aria-label="上次观看"
                      className="size-1.5 shrink-0 rounded-full bg-cinnabar"
                    />
                  )}
                </button>
              )
            })}
          </div>

          {rawEpisodes.length > COLLAPSED_EPISODE_LIMIT && (
            <button
              type="button"
              onClick={() => setEpisodesExpanded((v) => !v)}
              className="flex w-full items-center justify-center gap-1 rounded-xl border border-haze/60 bg-ink-raised/70 py-2 text-[12px] font-medium text-paper-muted transition-colors hover:border-cinnabar/40 hover:text-paper"
            >
              {episodesExpanded ? (
                <>
                  收起集数列表 <ChevronUp size={14} />
                </>
              ) : (
                <>
                  展开全部 {rawEpisodes.length} 集 <ChevronDown size={14} />
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* 3. 猜你喜欢：3 列竖版海报网格 */}
      {related.length > 0 && (
        <section aria-label="猜你喜欢" className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 font-display text-[15px] font-semibold text-paper">
              <Sparkles size={14} className="text-cinnabar-fg" />
              猜你喜欢
            </h3>
            <span className="font-mono text-[11px] text-paper-faint tabular-nums">
              {related.length} 部
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
            {related.map((item) => (
              <button
                key={item.originUrl}
                type="button"
                onClick={() => onOpenRelatedItem(item)}
                className="group flex flex-col overflow-hidden rounded-xl text-left transition-transform active:scale-[0.98]"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-haze/50 bg-ink-raised">
                  {item.image ? (
                    <InkImage
                      src={item.image}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-paper/5 text-paper-faint">
                      <Film size={16} strokeWidth={1.5} />
                    </div>
                  )}
                  {item.badge && (
                    <span className="absolute top-1.5 left-1.5 max-w-[78%] truncate rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium leading-none text-white backdrop-blur-xs">
                      {item.badge}
                    </span>
                  )}
                  {item.score != null && item.score > 0 && (
                    <span className="absolute top-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold leading-none text-amber-300 tabular-nums backdrop-blur-xs">
                      {item.score.toFixed(1)}
                    </span>
                  )}
                </div>
                <h4
                  className="mt-1.5 line-clamp-2 px-0.5 text-[12px] font-medium leading-[1.32] text-paper transition-colors group-hover:text-cinnabar-fg"
                  title={item.title}
                >
                  {item.title}
                </h4>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
})
