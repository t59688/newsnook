import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Cast,
  Check,
  ChevronRight,
  Copy,
  Download,
  ListVideo,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { InkVideoPlayer, type InkVideoPlayerControlHandle } from '../../components/InkVideoPlayer'
import { acquireNativeChromeTheme } from '../../lib/nativeChrome'
import { mediaResourceFormatLabel, mediaResourceTitle } from '../mediaSniffer/presentation'
import type { MediaResourceDescriptor } from '../mediaSniffer/types'
import { browserResourceTracks } from './browserMedia'
import { nativeBrowser } from './nativeBrowser'

function mediaHostLabel(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function isDirectDownloadable(resource: MediaResourceDescriptor): boolean {
  if (!/^https?:\/\//i.test(resource.url)) return false
  if (resource.type === 'hls' || resource.type === 'dash') return false
  if (/\.(m3u8|mpd)(\?|#|$)/i.test(resource.url)) return false
  return true
}

function resourceKey(resource: MediaResourceDescriptor): string {
  return `${resource.id || ''}|${resource.url}|${resource.type}`
}

export interface BrowserMediaPlayerPageProps {
  selection: number
  resource: MediaResourceDescriptor
  resources: MediaResourceDescriptor[]
  title: string
  playError: string
  canScanMedia: boolean
  scanningPending: boolean
  overlayContainer: HTMLElement | null
  onBack: () => void
  onSelectResource: (resource: MediaResourceDescriptor) => void
  onOpenMediaList: () => void
  onScanMedia: () => void
  onCopyUrl: (url: string) => Promise<void>
  onNotice: (notice: { message: string; error?: boolean }) => void
  onPlaybackError: (message: string) => void
}

export function BrowserMediaPlayerPage({
  selection,
  resource,
  resources,
  title,
  playError,
  canScanMedia,
  scanningPending,
  overlayContainer,
  onBack,
  onSelectResource,
  onOpenMediaList,
  onScanMedia,
  onCopyUrl,
  onNotice,
  onPlaybackError,
}: BrowserMediaPlayerPageProps) {
  const controlRef = useRef<InkVideoPlayerControlHandle | null>(null)
  const [copied, setCopied] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const copiedTimer = useRef<number | null>(null)

  useEffect(() => acquireNativeChromeTheme('dark'), [])

  useEffect(() => {
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    }
  }, [])

  useEffect(() => {
    setCopied(false)
  }, [resource.url])

  const activeIndex = useMemo(() => {
    const exact = resources.findIndex((item) => resourceKey(item) === resourceKey(resource))
    if (exact >= 0) return exact
    return resources.findIndex((item) => item.url === resource.url)
  }, [resource, resources])

  const prevResource = activeIndex > 0 ? resources[activeIndex - 1] : null
  const nextResource = activeIndex >= 0 && activeIndex < resources.length - 1 ? resources[activeIndex + 1] : null
  const formatLabel = mediaResourceFormatLabel(resource)
  const displayTitle = mediaResourceTitle(resource, activeIndex >= 0 ? activeIndex + 1 : 1, title) || '网页视频'
  const activeHost = mediaHostLabel(resource.url) || mediaHostLabel(resource.pageUrl)
  const activeTracks = useMemo(() => browserResourceTracks(resource), [resource])
  const directDownload = isDirectDownloadable(resource)
  const subtitleParts = [formatLabel, activeTracks[0], activeHost].filter(Boolean)

  const handleCopy = async () => {
    await onCopyUrl(resource.url)
    setCopied(true)
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800)
  }

  const handleDownload = async () => {
    if (downloading) return
    if (!directDownload) {
      await onCopyUrl(resource.url)
      onNotice({
        message: `${formatLabel} 流媒体不支持单文件直下，已复制链接`,
      })
      return
    }
    setDownloading(true)
    try {
      if (Capacitor.getPlatform() === 'android') {
        const result = await nativeBrowser.downloadMedia({
          url: resource.url,
          title: displayTitle,
          headers: resource.requestHeaders,
        })
        onNotice({ message: result.fileName ? `已加入下载：${result.fileName}` : '已加入系统下载' })
      } else {
        const link = document.createElement('a')
        link.href = resource.url
        link.download = `${displayTitle}.mp4`
        link.rel = 'noopener noreferrer'
        link.target = '_blank'
        document.body.appendChild(link)
        link.click()
        link.remove()
        onNotice({ message: '已尝试开始下载' })
      }
    } catch (error) {
      onNotice({
        message: error instanceof Error && error.message ? error.message : '下载失败，请复制链接重试',
        error: true,
      })
    } finally {
      setDownloading(false)
    }
  }

  const handleFullscreen = (orientation: 'portrait' | 'landscape') => {
    void controlRef.current?.enterFullscreen(orientation)
  }

  const handleCast = () => {
    controlRef.current?.openCast()
  }

  return (
    <div
      className="browser-player-page absolute inset-0 z-20 flex flex-col"
      role="region"
      aria-label="网页视频播放"
    >
      {/* 上部：无圆角、通栏黑色影院播放区 */}
      <div className="browser-player-stage shrink-0" style={{ paddingTop: 'var(--sat)' }}>
        <header className="browser-player-topbar">
          <button
            type="button"
            aria-label="返回网页"
            onClick={onBack}
            className="browser-player-back"
          >
            <ArrowLeft size={21} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <span className="browser-player-topbar-title" title={displayTitle}>
            {displayTitle}
          </span>
          <span className="browser-player-topbar-meta">
            <span className="browser-player-format-pill">{formatLabel}</span>
            {resources.length > 0 && activeIndex >= 0 && (
              <span className="browser-player-index-pill">
                {activeIndex + 1}/{resources.length}
              </span>
            )}
          </span>
        </header>

        <div className="browser-player-canvas">
          <InkVideoPlayer
            key={selection}
            src={resource.url}
            resources={resources}
            title={displayTitle}
            format={resource.type}
            sourcePage={resource.pageUrl}
            requestHeaders={resource.requestHeaders}
            extraUrls={resource.relatedUrls}
            autoPlay
            frameless
            controlRef={controlRef}
            mediaPageHost={false}
            animateFullscreen
            overlayContainer={overlayContainer ?? undefined}
            suppressResourceFab
            onPlaybackError={() => onPlaybackError('视频播放失败，请切换其他资源或重试')}
          />
        </div>
      </div>

      {/* 下部：原生分组质感工具区 */}
      <div
        className="browser-player-dock min-h-0 flex-1 overflow-y-auto"
        style={{ paddingBottom: 'var(--sab)' }}
      >
        <div className="browser-player-dock-inner">
          {playError && (
            <div role="alert" className="browser-player-error">
              <AlertCircle size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{playError}</span>
            </div>
          )}

          {/* 卡片 1：当前播放信息 + 导航控制 */}
          <section className="browser-player-card" aria-label="播放导航">
            <button
              type="button"
              onClick={onOpenMediaList}
              className="browser-player-card-head browser-player-card-head-tap"
              aria-label={`当前播放：${displayTitle}，点击查看嗅探列表`}
            >
              <div className="min-w-0 flex-1">
                <div className="browser-player-now-row">
                  <span className="browser-player-now-label">当前播放</span>
                  <span className="browser-player-now-title">{displayTitle}</span>
                </div>
                {subtitleParts.length > 0 && (
                  <p className="browser-player-now-sub">{subtitleParts.join(' · ')}</p>
                )}
              </div>
              <ChevronRight size={17} strokeWidth={1.8} className="browser-player-chevron" aria-hidden="true" />
            </button>

            <div className="browser-player-action-grid">
              <button
                type="button"
                className="browser-player-action"
                disabled={!prevResource}
                onClick={() => prevResource && onSelectResource(prevResource)}
              >
                <span className="browser-player-action-icon">
                  <SkipBack size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">上一个</span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                disabled={!nextResource}
                onClick={() => nextResource && onSelectResource(nextResource)}
              >
                <span className="browser-player-action-icon">
                  <SkipForward size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">下一个</span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                onClick={onOpenMediaList}
              >
                <span className="browser-player-action-icon browser-player-action-icon-badge">
                  <ListVideo size={20} strokeWidth={1.8} aria-hidden="true" />
                  {resources.length > 0 && (
                    <span className="browser-player-action-count">{resources.length}</span>
                  )}
                </span>
                <span className="browser-player-action-label">嗅探列表</span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                onClick={() => handleFullscreen('portrait')}
              >
                <span className="browser-player-action-icon">
                  <RectangleVertical size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">纵向全屏</span>
              </button>
            </div>
          </section>

          {/* 卡片 2：常用操作 */}
          <section className="browser-player-card" aria-label="常用操作">
            <div className="browser-player-card-head">
              <h3 className="browser-player-card-title">常用操作</h3>
              {!directDownload && (
                <span className="browser-player-card-hint">流媒体可复制链接</span>
              )}
            </div>

            <div className="browser-player-action-grid">
              <button
                type="button"
                className="browser-player-action"
                onClick={() => handleFullscreen('landscape')}
              >
                <span className="browser-player-action-icon">
                  <RectangleHorizontal size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">横向全屏</span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                disabled={downloading}
                onClick={() => void handleDownload()}
              >
                <span className="browser-player-action-icon">
                  <Download size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">
                  {downloading ? '处理中' : '下载'}
                </span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                onClick={() => void handleCopy()}
              >
                <span className={`browser-player-action-icon ${copied ? 'is-active' : ''}`}>
                  {copied
                    ? <Check size={20} strokeWidth={2} aria-hidden="true" />
                    : <Copy size={20} strokeWidth={1.8} aria-hidden="true" />}
                </span>
                <span className="browser-player-action-label">{copied ? '已复制' : '复制'}</span>
              </button>

              <button
                type="button"
                className="browser-player-action"
                onClick={handleCast}
              >
                <span className="browser-player-action-icon">
                  <Cast size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="browser-player-action-label">投屏</span>
              </button>
            </div>
          </section>

          {/* 卡片 3：嗅探资源直切列表 */}
          <section className="browser-player-card" aria-label="嗅探资源">
            <div className="browser-player-card-head">
              <div className="browser-player-list-heading">
                <h3 className="browser-player-card-title">嗅探资源</h3>
                <span className="browser-player-list-count">{resources.length}</span>
              </div>
              <button
                type="button"
                disabled={!canScanMedia || scanningPending}
                onClick={onScanMedia}
                className="browser-player-rescan"
              >
                <RefreshCw size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>重新扫描</span>
              </button>
            </div>

            {resources.length > 0 ? (
              <ul className="browser-player-source-list">
                {resources.map((item, index) => {
                  const isActive = index === activeIndex
                  const fmt = mediaResourceFormatLabel(item)
                  const itemHost = mediaHostLabel(item.url) || mediaHostLabel(item.pageUrl)
                  const itemTracks = browserResourceTracks(item)
                  const meta = [itemTracks[0], itemHost].filter(Boolean).join(' · ')
                  return (
                    <li key={resourceKey(item)}>
                      <button
                        type="button"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          if (!isActive) onSelectResource(item)
                        }}
                        className={`browser-player-source-item ${isActive ? 'is-active' : ''}`}
                      >
                        <span className="browser-player-source-badge">{fmt}</span>
                        <span className="min-w-0 flex-1 text-left">
                          <span className="browser-player-source-title">
                            {mediaResourceTitle(item, index + 1, title) || `视频资源 ${index + 1}`}
                          </span>
                          {meta && <span className="browser-player-source-meta">{meta}</span>}
                        </span>
                        {isActive && (
                          <span className="browser-player-source-state">
                            <span className="browser-player-eq" aria-hidden="true">
                              <i /><i /><i />
                            </span>
                            播放中
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="browser-player-source-empty">
                暂未发现更多可切换资源
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
