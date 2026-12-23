import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import { Capacitor } from '@capacitor/core'
import { ArrowLeft, BookmarkCheck, BookmarkPlus, ChevronDown, Globe, Languages, LoaderCircle, LockKeyhole, MessageSquare, MoreHorizontal, RefreshCw, ScrollText, Volume2, X } from 'lucide-react'

import { AiSpeedReadPanel } from '../components/AiSpeedReadPanel'
import { ImageLightbox } from '../components/ImageLightbox'
import { collectImageGallery, type ImageGallery } from '../lib/imageGallery'
import { EinkReaderMenu } from '../components/EinkReaderMenu'
import { ReaderMoreMenu } from '../components/ReaderMoreMenu'
import { ReaderScrollIndicator } from '../components/ReaderScrollIndicator'
import { ReaderTranslationBar } from '../components/ReaderTranslationBar'
import { ReaderTranslationMenu, type ReaderTranslationMode } from '../components/ReaderTranslationMenu'
import { ShareArticleSheet } from '../components/ShareArticleSheet'
import { InkAudioPlayer } from '../components/InkAudioPlayer'
import { InkImage } from '../components/InkImage'
import { InkVideoPlayer } from '../components/InkVideoPlayer'
import { InlineArticleAudio } from '../components/InlineArticleAudio'
import { InlineArticleVideos, VideoSniffPlaceholder } from '../components/InlineArticleVideos'
import { InlineYoutubeEmbeds } from '../components/InlineYoutubeEmbeds'
import {
  OriginPlayerSurface,
  type OriginPlayerCloseHandle,
} from '../components/OriginPlayerSurface'
import { shouldUseOriginPlayerSurface } from '../features/mediaSniffer/originPlayerGate'
import { openContentLink } from '../features/browser/browserOpen'
import { loadPrestoredBody } from '../features/prestore/store'
import { loadCachedBody, saveCachedBody } from '../lib/bodyCache'
import { withArticlePreviewImage } from '../lib/articlePreview'
import { log } from '../lib/logger'
import { addVolumePageTurnListener, setVolumePageTurnEnabled } from '../lib/volumePageTurn'
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack'
import { useNetworkStatus } from '../hooks/useNetworkStatus'
import { usePagedReader } from '../hooks/usePagedReader'
import { useProgressiveImages } from '../hooks/useProgressiveImages'
import { useReaderFontPinch } from '../hooks/useReaderFontPinch'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useStartupBlocker } from '../hooks/useStartupReadiness'
import { nativeArticleImageMatcher, revokeBlobUrl } from '../features/proxy/hydrateImages'
import { resolveArticleImageLoading, type ArticleImageMode } from '../lib/articleImagePolicy'
import { prepareArticleMediaHtml, DEFERRED_SRC_ATTR, type DeferredHostPhase } from '../lib/deferReaderMedia'
import { stageYoutubeEmbedsInHtml } from '../lib/youtubeEmbeds'
import { shouldAutoLoadMedia } from '../lib/mediaLoadPolicy'
import { revealReader } from '../lib/motion'
import { SCROLL_SURFACE_ATTR } from '../lib/gestureStyles'
import {
  flushReadingPositions,
  forgetReadingPosition,
  readingPositionOf,
  rememberReadingPosition,
  resolveScrollTop,
} from '../lib/readingPosition'
import { buildClipboardText, copyShareText, shareArticle } from '../lib/shareArticle'
import { buildArticleMarkdown, exportMarkdownFile, markdownFileName } from '../lib/articleMarkdown'
import {
  SHARE_FALLBACK_TITLE,
  buildShareUrl,
  isPendingShareTitle,
  newShareSalt,
  sharePayloadFromArticle,
  usableShareTitle,
  withResolvedShareTitle,
} from '../lib/shareLink'
import {
  resolveArticleBody,
  pageUserAgentForArticle,
  type BodySource,
  type CatalogDetailPayload,
  type PublisherPreviewSource,
} from '../lib/resolveBody'
import { articleCoverUrl } from '../lib/articleAudio'
import { isCachedExcerptSource, isExcerptUpgrade, isPublisherPreviewSource, shouldRecheckCachedExcerpt, shouldReplaceCachedBody } from '../lib/feedBodyEvidence'
import { shouldRenderStandaloneCover } from '../lib/articlePreview'
import { articleRelativeTime } from '../lib/time'
import { extractEmbeddedVideoPageUrl } from '../lib/videoArticle'
import type { Article } from '../lib/types'
import type { TypographyPrefs } from '../sources/preferences'
import { resolveAiFeatureConfig } from '../features/translation/aiConfig'
import { createTranslationService } from '../features/translation/service'
import {
  translationDisplayModeLabel,
  translationLanguageLabel,
  translationProviderLabel,
} from '../features/translation/config'
import type {
  TranslatedArticleContent,
  TranslationDisplayMode,
  TranslationPrefs,
} from '../features/translation/types'
import { hasSpeedReadableText } from '../features/speedRead/service'
import { useSpeedRead } from '../features/speedRead/useSpeedRead'
import { ReadAloudBar } from '../features/readAloud/ReadAloudBar'
import { segmentArticle } from '../features/readAloud/segmenter'
import { useReadAloud } from '../features/readAloud/useReadAloud'
import type { ReadAloudPrefs } from '../features/readAloud/types'
import { fetchCommentCount, supportsComments } from '../features/comments/service'
import { CommentsDrawer } from '../features/comments/components/CommentsDrawer'
import { articleFromRelatedLink } from '../features/catalogEngine/toArticles'
import { recordCmsWatch } from '../features/siteCatalog/watchHistory'
import { CmsCinemaDetailPanel } from '../components/CmsCinemaDetailPanel'
import { isCustomSourceId, type NewsSource } from '../sources/registry'
import { isVideoDocumentUrl } from '../lib/videoDocumentUrl'
import type { InkVideoPlayerFullscreenHandle } from '../components/InkVideoPlayer'

interface Props {
  article: Article
  saved: boolean
  onClose: () => void
  onToggleLater: (article: Article) => boolean | void
  onCacheChange: (article?: Article) => void
  /** 返回 true 表示已消费系统返回（例如关闭大图），供 App 回退栈使用 */
  overlayCloserRef?: MutableRefObject<(() => boolean) | null>
  translationPrefs: TranslationPrefs
  onTranslationPrefsChange?: (patch: Partial<TranslationPrefs>) => void
  onOpenTranslationSettings?: () => void
  readAloudPrefs: ReadAloudPrefs
  customSources?: NewsSource[]
  /** 墨水屏模式：分页阅读；false/缺省时保持滚动阅读 */
  einkMode?: boolean
  /** 当前正文字号倍率（墨水屏菜单调节） */
  fontScale?: number
  onTypographyChange?: (patch: Partial<TypographyPrefs>) => void
  /** 墨水屏菜单「设置」：打开应用设置并保留返回阅读 */
  onOpenSettings?: () => void
  /** 详情页相关卡片：站内打开，不跳出阅读器 */
  onOpenRelated?: (article: Article) => void
  /** Android：仅 Wi-Fi 自动加载阅读页音视频。 */
  wifiOnlyAutoLoadMedia?: boolean
  articleImageMode?: ArticleImageMode
  /** A covering browser owns the initial surface while this reader restores in the background. */
  startupVisible?: boolean
}

type LoadState = 'loading' | 'ready' | 'error'

const BODY_SOURCE_LABELS: Record<BodySource, string> = {
  feed: '来自订阅源正文',
  'feed-excerpt': '来自订阅源 · 完整性未确认',
  'publisher-preview': '原站预览',
  'publisher-login-preview': '原站预览',
  'publisher-paid-preview': '原站预览',
  readability: '来自原站网页',
  netease: '来自网易正文接口',
  video: '视频报道 · 应用内播放',
  blocked: '原站正文不可读取 · 仅摘要',
}

const PUBLISHER_ACCESS_COPY: Record<PublisherPreviewSource, { title: string; description: string; action: string }> = {
  'publisher-preview': {
    title: '原站限制阅读',
    description: '公开预览到此结束。请前往原站查看阅读条件。',
    action: '前往原站继续阅读',
  },
  'publisher-login-preview': {
    title: '登录后继续阅读',
    description: '公开预览到此结束。请登录原站，按账号权限继续阅读。',
    action: '前往原站登录',
  },
  'publisher-paid-preview': {
    title: '订阅或付费后阅读',
    description: '公开预览到此结束。后续内容需在原站订阅或购买。',
    action: '查看原站订阅方式',
  },
}

export function ReaderScreen({
  article,
  saved,
  onClose,
  onToggleLater,
  onCacheChange,
  overlayCloserRef,
  translationPrefs,
  onTranslationPrefsChange,
  onOpenTranslationSettings,
  readAloudPrefs,
  customSources,
  einkMode = false,
  fontScale = 1,
  onTypographyChange,
  onOpenSettings,
  onOpenRelated,
  wifiOnlyAutoLoadMedia = false,
  articleImageMode = 'always',
  startupVisible = true,
}: Props) {
  const reduced = useReducedMotion()
  const { connectionType } = useNetworkStatus()
  const shellRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const proseRef = useRef<HTMLDivElement>(null)
  const contentMeasureRef = useRef<HTMLDivElement>(null)
  const prevEinkRef = useRef(einkMode)
  const videoFullscreenRef = useRef<InkVideoPlayerFullscreenHandle | null>(null)
  const originPlayerCloseRef = useRef<OriginPlayerCloseHandle | null>(null)

  const isVideoDocument = article.contentType === 'video' || (isCustomSourceId(article.sourceId) && isVideoDocumentUrl(article.originUrl))
  const feedEmbeddedPlayerUrl = useMemo(
    () => article.contentType === 'video' ? extractEmbeddedVideoPageUrl(article.contentHtml) : undefined,
    [article.contentHtml, article.contentType],
  )
  // Keep ordinary article extraction static in data-saving modes; dedicated
  // video pages remain on their own player pipeline.
  const runtimeMedia = articleImageMode === 'always' || isVideoDocument
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [html, setHtml] = useState('')
  const [bodySource, setBodySource] = useState<BodySource | null>(null)
  const useOriginSurface = !article.videoUrl && shouldUseOriginPlayerSurface({
    sourceId: article.sourceId,
    contentType: bodySource === 'video' || isVideoDocument ? 'video' : article.contentType,
  })
  const [resolvedOriginUrl, setResolvedOriginUrl] = useState<string | undefined>()
  const [resolvedTitle, setResolvedTitle] = useState<string | undefined>()
  const [catalogDetail, setCatalogDetail] = useState<CatalogDetailPayload | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [fromCache, setFromCache] = useState(false)
  const [excerptSavedAt, setExcerptSavedAt] = useState<number | null>(null)
  const [lastReconnectAt, setLastReconnectAt] = useState(0)
  const lastConnectionTypeRef = useRef<string | null>(null)
  const excerptAttemptRef = useRef<{ id: string; at: number } | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const [localBodyRestoredFor, setLocalBodyRestoredFor] = useState<string | null>(null)
  const localBodyRestorePending = retryToken === 0 && !isVideoDocument &&
    localBodyRestoredFor !== article.id
  useStartupBlocker(startupVisible && localBodyRestorePending)
  const [unlockedMediaUrls, setUnlockedMediaUrls] = useState<string[]>([])
  const [mediaPlayables, setMediaPlayables] = useState<Record<string, string>>({})
  const mediaPlayablesRef = useRef(mediaPlayables)
  mediaPlayablesRef.current = mediaPlayables
  const [deferredPhases, setDeferredPhases] = useState<Record<string, DeferredHostPhase>>({})
  const [lightbox, setLightbox] = useState<ImageGallery | null>(null)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentCount, setCommentCount] = useState<number | undefined>()
  const [translated, setTranslated] = useState<TranslatedArticleContent | null>(null)
  const [showTranslation, setShowTranslation] = useState(false)
  const [translationState, setTranslationState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [translationError, setTranslationError] = useState('')
  const translationAbortRef = useRef<AbortController | null>(null)
  const pendingPartialRef = useRef<TranslatedArticleContent | null>(null)
  const partialFrameRef = useRef(0)
  const [exportingMarkdown, setExportingMarkdown] = useState(false)
  const [activeDisplayMode, setActiveDisplayMode] = useState<TranslationDisplayMode>(
    translationPrefs.displayMode,
  )
  const [translationMenuOpen, setTranslationMenuOpen] = useState(false)
  const [translationBarDismissed, setTranslationBarDismissed] = useState(false)

  useEffect(() => {
    setActiveDisplayMode(translationPrefs.displayMode)
  }, [translationPrefs.displayMode])

  const currentTranslationMode: ReaderTranslationMode = !showTranslation
    ? 'original'
    : activeDisplayMode === 'compare'
      ? 'compare'
      : 'replace'

  const handleSelectTranslationMode = useCallback(
    (mode: ReaderTranslationMode) => {
      if (mode === 'original') {
        setShowTranslation(false)
      } else {
        setActiveDisplayMode(mode)
        setShowTranslation(true)
        onTranslationPrefsChange?.({ displayMode: mode })
      }
    },
    [onTranslationPrefsChange],
  )

  const canComment = useMemo(
    () => supportsComments({ ...article, originUrl: resolvedOriginUrl || article.originUrl }),
    [article, resolvedOriginUrl],
  )

  useEffect(() => {
    if (!canComment) return
    const controller = new AbortController()
    void fetchCommentCount(
      { ...article, originUrl: resolvedOriginUrl || article.originUrl },
      controller.signal,
    ).then((count) => {
      if (typeof count === 'number') {
        setCommentCount(count)
      }
    })
    return () => controller.abort()
  }, [article, resolvedOriginUrl, canComment])

  const [pillVisible, setPillVisible] = useState(true)
  const [chromeVisible, setChromeVisible] = useState(true)
  const [einkMenuOpen, setEinkMenuOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [shareSheetOpen, setShareSheetOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [resumedPosition, setResumedPosition] = useState(false)
  const lastScrollTopRef = useRef(0)
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollRafRef = useRef(0)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 已为哪篇文章恢复过位置，避免重排或重新测量时把人反复弹回去 */
  const restoredForRef = useRef<string | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 2200)
  }, [])

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!resumedPosition) return
    const timer = setTimeout(() => setResumedPosition(false), 5000)
    return () => clearTimeout(timer)
  }, [resumedPosition])

  const pinchEnabled =
    !einkMode && loadState === 'ready' && !lightbox && !commentsOpen

  const { hudLabel } = useReaderFontPinch({
    targetRef: rootRef,
    fontScale,
    enabled: pinchEnabled,
    onCommit: (next) => onTypographyChange?.({ fontScale: next }),
  })

  // 返回键：视频全屏时先退出全屏（回到文章页），而不是直接关闭文章
  useEffect(() => {
    if (!overlayCloserRef) return
    const prev = overlayCloserRef.current
    overlayCloserRef.current = () => {
      if (originPlayerCloseRef.current?.closeCustom()) return true
      const handle = videoFullscreenRef.current
      if (handle?.immersive) {
        handle.exit()
        return true
      }
      return prev ? prev() : false
    }
    return () => {
      overlayCloserRef.current = prev
    }
  }, [overlayCloserRef])

  useEffect(() => {
    if (!overlayCloserRef) return
    if (translationMenuOpen) {
      const prev = overlayCloserRef.current
      overlayCloserRef.current = () => {
        setTranslationMenuOpen(false)
        return true
      }
      return () => {
        overlayCloserRef.current = prev
      }
    }
    if (shareSheetOpen) {
      const prev = overlayCloserRef.current
      overlayCloserRef.current = () => {
        setShareSheetOpen(false)
        return true
      }
      return () => {
        overlayCloserRef.current = prev
      }
    }
    if (einkMenuOpen) {
      const prev = overlayCloserRef.current
      overlayCloserRef.current = () => {
        setEinkMenuOpen(false)
        return true
      }
      return () => {
        overlayCloserRef.current = prev
      }
    }
    if (moreMenuOpen) {
      const prev = overlayCloserRef.current
      overlayCloserRef.current = () => {
        setMoreMenuOpen(false)
        return true
      }
      return () => {
        overlayCloserRef.current = prev
      }
    }
    if (commentsOpen) {
      const prev = overlayCloserRef.current
      overlayCloserRef.current = () => {
        setCommentsOpen(false)
        return true
      }
      return () => {
        overlayCloserRef.current = prev
      }
    }
  }, [
    commentsOpen,
    einkMenuOpen,
    moreMenuOpen,
    overlayCloserRef,
    shareSheetOpen,
    translationMenuOpen,
  ])

  const handleScroll = useCallback(() => {
    if (einkMode) return
    if (scrollRafRef.current) return
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0
      const el = rootRef.current
      if (!el) return
      const currentScrollTop = el.scrollTop
      const delta = currentScrollTop - lastScrollTopRef.current

      if (currentScrollTop < 50 || delta < -8) {
        setPillVisible(true)
      } else if (delta > 15 && currentScrollTop > 80) {
        setPillVisible(false)
      }
      lastScrollTopRef.current = currentScrollTop

      // 位置记忆只更新内存表，落盘由 readingPosition 自行节流
      if (restoredForRef.current === article.id) {
        rememberReadingPosition(article.id, {
          scrollTop: currentScrollTop,
          scrollRange: Math.max(el.scrollHeight - el.clientHeight, 0),
        })
      }
    })

    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current)
    scrollTimeoutRef.current = setTimeout(() => {
      setPillVisible(true)
    }, 450)
  }, [article.id, einkMode])

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current)
      }
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current)
      }
      flushReadingPositions()
    }
  }, [])

  useEffect(() => {
    restoredForRef.current = null
    setResumedPosition(false)
    setMoreMenuOpen(false)
  }, [article.id])

  /**
   * 跨会话恢复滚动位置：正文就绪后内容高度还会随图片加载增长，
   * 这里轮询几次直到可滚动区域出现，再按比例落回上次读到的位置。
   */
  useEffect(() => {
    if (einkMode || loadState !== 'ready') return
    if (restoredForRef.current === article.id) return

    const position = readingPositionOf(article.id)
    if (!position || position.scrollTop <= 0) {
      restoredForRef.current = article.id
      return
    }

    let attempts = 0
    let timer: ReturnType<typeof setTimeout> | null = null

    const attempt = () => {
      timer = null
      const el = rootRef.current
      if (!el || restoredForRef.current === article.id) return

      // 用户已经自己滚起来了就别再抢位置
      if (el.scrollTop > 8) {
        restoredForRef.current = article.id
        return
      }

      const range = Math.max(el.scrollHeight - el.clientHeight, 0)
      const target = range > 0 ? resolveScrollTop(position, range) : 0
      if (target > 0) {
        el.scrollTop = target
        lastScrollTopRef.current = target
        restoredForRef.current = article.id
        setResumedPosition(true)
        return
      }

      attempts += 1
      if (attempts < 12) timer = setTimeout(attempt, 140)
      else restoredForRef.current = article.id
    }

    attempt()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [article.id, einkMode, html.length, loadState])

  // 屏幕右侧边缘向左滑动手势拉出跟贴
  useEffect(() => {
    const element = shellRef.current
    if (!element || !canComment || commentsOpen || lightbox) return

    let startX = 0
    let startY = 0
    let isTracking = false

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target
      if (target instanceof Element && target.closest('[data-reader-scroll-indicator]')) {
        return
      }
      if (e.touches.length !== 1) return
      const touch = e.touches[0]
      if (window.innerWidth - touch.clientX <= 38) {
        startX = touch.clientX
        startY = touch.clientY
        isTracking = true
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!isTracking || e.touches.length !== 1) return
      const touch = e.touches[0]
      const deltaX = touch.clientX - startX
      const deltaY = touch.clientY - startY

      if (Math.abs(deltaY) > Math.abs(deltaX) * 1.5 && Math.abs(deltaY) > 15) {
        isTracking = false
      }
    }

    const onTouchEnd = (e: TouchEvent) => {
      if (!isTracking) return
      isTracking = false
      const touch = e.changedTouches[0]
      const deltaX = touch.clientX - startX
      const deltaY = touch.clientY - startY

      if (deltaX <= -36 && Math.abs(deltaX) > Math.abs(deltaY) * 1.1) {
        setCommentsOpen(true)
      }
    }

    element.addEventListener('touchstart', onTouchStart, { passive: true })
    element.addEventListener('touchmove', onTouchMove, { passive: true })
    element.addEventListener('touchend', onTouchEnd, { passive: true })

    return () => {
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('touchend', onTouchEnd)
    }
  }, [canComment, commentsOpen, lightbox])

  useEdgeSwipeBack({
    containerRef: shellRef,
    onBack: onClose,
    disabled: Boolean(lightbox || commentsOpen || einkMenuOpen || moreMenuOpen || shareSheetOpen),
    reduced,
  })

  useEffect(() => {
    const root = proseRef.current
    if (!root || loadState !== 'ready') return

    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (event.defaultPrevented || !(target instanceof Element)) return
      const link = target.closest<HTMLAnchorElement>('a[href]')
      if (link?.getAttribute('data-reader-role') === 'catalog-episode') {
        const href = link.href
        if (href && onOpenRelated) {
          event.preventDefault()
          event.stopPropagation()
          const epTitle =
            link.getAttribute('data-episode-title') ||
            link.textContent?.replace(/\s+/g, ' ').trim() ||
            '选集'
          const combinedTitle = article.title ? `${article.title} · ${epTitle}` : epTitle
          onOpenRelated({
            ...articleFromRelatedLink(article, href, combinedTitle, article.image),
            contentType: 'video',
          })
          return
        }
      }
      if (link?.getAttribute('data-reader-role') === 'related-item') {
        const href = link.href
        if (href && onOpenRelated) {
          event.preventDefault()
          event.stopPropagation()
          const title =
            link.getAttribute('data-related-title') ||
            link.textContent?.replace(/\s+/g, ' ').trim() ||
            href
          const img = link.querySelector('img')
          onOpenRelated(
            articleFromRelatedLink(
              article,
              href,
              title,
              img?.currentSrc || img?.getAttribute('src') || undefined,
            ),
          )
          return
        }
      }
      if (
        !einkMode && target instanceof HTMLImageElement &&
        !target.classList.contains('async-img-failed') &&
        !(target.getAttribute(DEFERRED_SRC_ATTR) && !target.getAttribute('src')) &&
        !target.closest('[data-reader-deferred]') &&
        !target.classList.contains('reader-img-badge') &&
        target.getAttribute('data-reader-role') !== 'badge'
      ) {
        const src = target.currentSrc || target.src
        if (src) {
          event.preventDefault()
          setLightbox(collectImageGallery(root, { src, alt: target.alt || '' }))
          return
        }
      }

      const href = link?.getAttribute('href')?.trim()
      if (href && !href.startsWith('#') && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        if (openContentLink(href, { baseUrl: resolvedOriginUrl || article.originUrl, returnToReader: true })) event.preventDefault()
      }
    }

    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }, [article, einkMode, html, loadState, onOpenRelated, resolvedOriginUrl, showTranslation, translated])

  useEffect(() => {
    setUnlockedMediaUrls([])
    setMediaPlayables((prev) => {
      for (const value of Object.values(prev)) revokeBlobUrl(value)
      return {}
    })
    setDeferredPhases({})
  }, [article.id])

  useEffect(() => {
    return () => {
      for (const value of Object.values(mediaPlayablesRef.current)) revokeBlobUrl(value)
    }
  }, [])

  useEffect(() => {
    translationAbortRef.current?.abort()
    translationAbortRef.current = null
    setTranslated(null)
    setShowTranslation(false)
    setTranslationState('idle')
    setTranslationError('')
  }, [
    article.id,
    translationPrefs.provider,
    translationPrefs.sourceLanguage,
    translationPrefs.targetLanguage,
  ])

  useEffect(
    () => () => {
      translationAbortRef.current?.abort()
    },
    [],
  )

  useEffect(() => {
    const controller = new AbortController()
    setError(null)

    /** 分享深链的标题是占位符；缓存里若存过真标题，命中时直接顶上，不必等联网 */
    const restoreTitle = (cachedArticle?: Article | null) => {
      if (!isPendingShareTitle(article.title)) return
      setResolvedTitle(usableShareTitle(cachedArticle?.title))
    }

    // 正文内容是静态的，命中缓存直接出，断网也能重读；重新抽取时才绕过
    if (retryToken === 0 && !isVideoDocument) {
      const cached = loadCachedBody(article.id)
      if (cached && !shouldReplaceCachedBody(article, cached)) {
        setHtml(cached.html)
        setBodySource(cached.bodySource)
        setExcerptSavedAt(isCachedExcerptSource(cached.bodySource) ? cached.savedAt : null)
        setFromCache(true)
        setLoadState('ready')
        setLocalBodyRestoredFor(article.id)
        restoreTitle(cached.article)
        if (cached.article === undefined) {
          saveCachedBody(article, {
            html: cached.html,
            bodySource: cached.bodySource,
          })
        }
        onCacheChange(withArticlePreviewImage(article, cached.html, cached.article?.image))
        return () => controller.abort()
      }
    }

    setLoadState('loading')
    setHtml('')
    setBodySource(null)
    setExcerptSavedAt(null)
    setResolvedOriginUrl(undefined)
    setResolvedTitle(undefined)
    setCatalogDetail(undefined)
    setFromCache(false)

    const loadFromNetwork = () => {
      // Startup waits for local recovery, never for an upstream network response.
      setLocalBodyRestoredFor(article.id)
      void resolveArticleBody(
        retryToken > 0 && article.videoUrl
          ? { ...article, videoUrl: undefined }
          : article,
        controller.signal,
        customSources,
        (resolved) => {
          if (controller.signal.aborted) return
          // 正文与媒体嗅探分开：先显示抽取结果，播放器地址稍后增量补上。
          setHtml(resolved.contentHtml)
          setResolvedTitle(resolved.title)
          if (resolved.catalogDetail) setCatalogDetail(resolved.catalogDetail)
          if (resolved.bodySource !== 'video') {
            const previewArticle = withArticlePreviewImage(withResolvedShareTitle(article, resolved.title), resolved.contentHtml, resolved.image)
            const cached = saveCachedBody(previewArticle, {
              html: resolved.contentHtml,
              bodySource: resolved.bodySource,
            })
            onCacheChange(previewArticle)
            if (!cached) log.storage.warn('Reader body cache write failed', article.id)
          }
        },
        { runtimeMedia },
      )
        .then((resolved) => {
          if (controller.signal.aborted) return
          setHtml(resolved.contentHtml)
          setBodySource(resolved.bodySource)
          setExcerptSavedAt(isCachedExcerptSource(resolved.bodySource) ? Date.now() : null)
          setResolvedOriginUrl(resolved.resolvedOriginUrl)
          setResolvedTitle(resolved.title)
          setCatalogDetail(resolved.catalogDetail)
          setLoadState('ready')
          if (resolved.catalogDetail && (resolved.bodySource === 'video' || resolved.catalogDetail.episodes.length > 0)) {
            const detail = resolved.catalogDetail
            const currentUrl = resolved.resolvedOriginUrl || article.originUrl || detail.pageUrl
            const matchedEp = detail.episodes
              .flatMap((g) => g.episodes)
              .find((ep) => ep.url === currentUrl)
            recordCmsWatch({
              sourceId: article.sourceId,
              originUrl: detail.pageUrl || currentUrl,
              title: detail.meta.title || resolved.title || article.title,
              image: detail.meta.poster || resolved.image || article.image,
              episodeUrl: matchedEp?.url,
              episodeTitle: matchedEp?.title,
            })
          }
          // 视频稿正文只是占位文案，缓存没有意义
          if (resolved.bodySource !== 'video') {
            const previewArticle = withArticlePreviewImage(withResolvedShareTitle(article, resolved.title), resolved.contentHtml, resolved.image)
            const cached = saveCachedBody(previewArticle, {
              html: resolved.contentHtml,
              bodySource: resolved.bodySource,
            })
            onCacheChange(previewArticle)
            if (!cached) log.storage.warn('Reader body cache write failed', article.id)
          }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return
          setError(err instanceof Error ? err.message : '正文加载失败')
          setLoadState('error')
        })
    }

    // 普通正文热缓存优先保持同步首屏；未命中时再读持久预存，最后才联网。
    if (retryToken === 0 && !isVideoDocument) {
      void loadPrestoredBody(article.id).then((prestored) => {
        if (controller.signal.aborted) return
        if (prestored && !shouldReplaceCachedBody(article, prestored)) {
          setHtml(prestored.html)
          setBodySource(prestored.bodySource)
          setExcerptSavedAt(isCachedExcerptSource(prestored.bodySource) ? prestored.savedAt : null)
          setFromCache(true)
          setLoadState('ready')
          setLocalBodyRestoredFor(article.id)
          restoreTitle(prestored.article)
          const previewArticle = withArticlePreviewImage(withResolvedShareTitle(article, prestored.article.title), prestored.html, prestored.article.image)
          if (!isCachedExcerptSource(prestored.bodySource)) {
            saveCachedBody(previewArticle, { html: prestored.html, bodySource: prestored.bodySource })
          }
          onCacheChange(previewArticle)
          return
        }
        loadFromNetwork()
      }).catch((error: unknown) => {
        if (controller.signal.aborted) return
        log.storage.warn('Reader prestored body restore failed', article.id, error)
        loadFromNetwork()
      })
    } else {
      loadFromNetwork()
    }

    return () => controller.abort()
  }, [article, customSources, onCacheChange, retryToken, isVideoDocument, runtimeMedia])

  // Offline-first: show a cached, unconfirmed excerpt immediately. Retry it
  // quietly when stale or on reconnection; never turn a transient failure into
  // a blank reader or an endless refetch loop.
  useEffect(() => {
    const onOnline = () => setLastReconnectAt(Date.now())
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])
  useEffect(() => {
    if (lastConnectionTypeRef.current === 'none' && connectionType && connectionType !== 'none') {
      setLastReconnectAt(Date.now())
    }
    lastConnectionTypeRef.current = connectionType
  }, [connectionType])
  useEffect(() => {
    if (retryToken !== 0 || loadState !== 'ready' || !isCachedExcerptSource(bodySource) ||
        excerptSavedAt === null || connectionType === 'none' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    const now = Date.now()
    if (!shouldRecheckCachedExcerpt(bodySource, excerptSavedAt, now, lastReconnectAt > excerptSavedAt)) return
    const previous = excerptAttemptRef.current
    if (previous?.id === article.id && now - previous.at < 2 * 60_000) return
    excerptAttemptRef.current = { id: article.id, at: now }
    const controller = new AbortController()
    const publisherPreview = isPublisherPreviewSource(bodySource)
    void resolveArticleBody(article, controller.signal, customSources, undefined, { directPublisherOnly: publisherPreview, runtimeMedia }).then((resolved) => {
      if (controller.signal.aborted) return
      const newer = loadCachedBody(article.id)
      if (newer && (newer.bodySource !== bodySource || newer.html !== html)) return
      if (!isExcerptUpgrade(html, resolved, publisherPreview)) {
        // Record a successful public check without replacing the readable copy
        // or touching a durable offline snapshot. Failures can still be retried.
        if (publisherPreview && isPublisherPreviewSource(resolved.bodySource)) {
          saveCachedBody(newer?.article ?? article, { html, bodySource: resolved.bodySource })
          setBodySource(resolved.bodySource)
          setExcerptSavedAt(Date.now())
        }
        return
      }
      const updated = withArticlePreviewImage(withResolvedShareTitle(article, resolved.title), resolved.contentHtml, resolved.image)
      saveCachedBody(updated, { html: resolved.contentHtml, bodySource: resolved.bodySource })
      setHtml(resolved.contentHtml)
      setBodySource(resolved.bodySource)
      setExcerptSavedAt(null)
      setFromCache(false)
      setResolvedOriginUrl(resolved.resolvedOriginUrl)
      setResolvedTitle(resolved.title)
      onCacheChange(updated)
    }).catch(() => { /* keep the readable, cached excerpt and try after cooldown */ })
    return () => controller.abort()
  }, [article, bodySource, connectionType, customSources, excerptSavedAt, html, loadState, onCacheChange, lastReconnectAt, retryToken, runtimeMedia])

  useEffect(() => {
    if (loadState === 'ready') {
      revealReader(rootRef.current, reduced)
    }
  }, [article.id, loadState, reduced])

  const displayedHtml = useMemo(() => {
    if (!showTranslation || !translated) return html
    if (activeDisplayMode === 'compare') {
      return translated.compareHtml || translated.html
    }
    return translated.replaceHtml || translated.html
  }, [showTranslation, translated, activeDisplayMode, html])
  useEffect(() => {
    if (
      loadState !== 'ready' ||
      article.contentType !== 'video' ||
      article.videoUrl ||
      !/data-media-pending=["']sniffing["']/i.test(html)
    ) return
    const timer = setTimeout(() => {
      setHtml((current) => current.replace(
        /data-media-pending=["']sniffing["']/gi,
        'data-media-pending="failed"',
      ))
    }, 15_000)
    return () => clearTimeout(timer)
  }, [article.contentType, article.videoUrl, html, loadState])
  const imageLoading = resolveArticleImageLoading(articleImageMode, connectionType)
  const coverUrl = imageLoading === 'none' ? undefined : articleCoverUrl(article.image)
  const articlePoster = imageLoading === 'auto' ? article.image : undefined
  // Any source can promote an inline image to the list cover. Keep the
  // editorial image and its caption, regardless of how the body was loaded.
  const showStandaloneCover = useMemo(
    () => loadState === 'ready' && shouldRenderStandaloneCover(coverUrl, html, article.originUrl),
    [loadState, coverUrl, article.originUrl, html],
  )
  const autoLoadMedia = shouldAutoLoadMedia({
    wifiOnlyAutoLoadMedia: Boolean(wifiOnlyAutoLoadMedia),
    isNative: Capacitor.isNativePlatform(),
    connectionType,
  })
  const unlockedSet = useMemo(() => new Set(unlockedMediaUrls), [unlockedMediaUrls])
  const deferredPhaseMap = useMemo(
    () => new Map(Object.entries(deferredPhases) as Array<[string, DeferredHostPhase]>),
    [deferredPhases],
  )
  const playableSrcMap = useMemo(() => new Map(Object.entries(mediaPlayables)), [mediaPlayables])
  const proseHtml = useMemo(
    () => {
      return prepareArticleMediaHtml(stageYoutubeEmbedsInHtml(displayedHtml), {
        images: imageLoading, autoLoadAv: autoLoadMedia,
        unlockedUrls: unlockedSet, phases: deferredPhaseMap, playableSrcByUrl: playableSrcMap,
        requiresNativeImage: nativeArticleImageMatcher(),
      })
    },
    [autoLoadMedia, imageLoading, displayedHtml, unlockedSet, deferredPhaseMap, playableSrcMap],
  )
  const onDeferredPhase = useCallback(
    (url: string, phase: DeferredHostPhase | 'loaded', playableSrc?: string) => {
      if (phase === 'loaded') {
        setUnlockedMediaUrls((prev) => (prev.includes(url) ? prev : [...prev, url]))
        setMediaPlayables((prev) => ({ ...prev, [url]: playableSrc || url }))
        setDeferredPhases((prev) => {
          if (!(url in prev)) return prev
          const next = { ...prev }
          delete next[url]
          return next
        })
        return
      }
      setDeferredPhases((prev) => (prev[url] === phase ? prev : { ...prev, [url]: phase }))
    },
    [],
  )
  const onUnlockedMedia = useCallback((url: string) => {
    setUnlockedMediaUrls((prev) => (prev.includes(url) ? prev : [...prev, url]))
  }, [])
  const comparing = Boolean(
    showTranslation && translated && activeDisplayMode === 'compare',
  )
  /** 分享深链没带标题，靠正文抽取补；抽取失败就换个中性说法，别一直显示占位 */
  const pendingTitle =
    isPendingShareTitle(article.title) && loadState === 'error'
      ? SHARE_FALLBACK_TITLE
      : article.title

  const canonicalTitle = resolvedTitle || pendingTitle
  const displayedTitle =
    showTranslation && translated && !comparing
      ? translated.title
      : canonicalTitle

  /** 分享深链进来的文章标题只是占位；收藏与再分享都用正文抽取补回的真标题 */
  const laterArticle = useMemo(
    () => withResolvedShareTitle(article, resolvedTitle),
    [article, resolvedTitle],
  )

  const handleToggleLater = () => {
    if (onToggleLater(laterArticle) === false) showToast('稍后读未能更新，请检查存储或从备份恢复。')
  }

  const readAloudDocument = useMemo(
    () =>
      loadState === 'ready'
        ? segmentArticle(article.id, displayedTitle, displayedHtml, {
            sourceName: article.sourceName,
            artwork: article.image,
          })
        : null,
    [
      article.id,
      article.image,
      article.sourceName,
      displayedHtml,
      displayedTitle,
      loadState,
    ],
  )
  const readAloud = useReadAloud(
    readAloudDocument,
    readAloudPrefs,
    translationPrefs.ai,
  )
  const readAloudState = readAloud.snapshot.state
  const readAloudCurrent = readAloud.isCurrentArticle
  const readAloudBusy =
    readAloudCurrent &&
    (readAloudState === 'loading' || readAloudState === 'playing')
  const toggleReadAloud = useCallback(() => {
    if (!readAloudCurrent) {
      void readAloud.start(true)
      return
    }
    if (readAloudState === 'loading' || readAloudState === 'playing') {
      void readAloud.pause()
      return
    }
    if (readAloudState === 'paused') {
      void readAloud.resume()
      return
    }
    void readAloud.start(readAloudState !== 'ended')
  }, [readAloud, readAloudCurrent, readAloudState])

  // 同一份偏好复用一个实例：AI 翻译部分失败后「重试」只补失败段，不重发已成功段
  const translationService = useMemo(
    () => createTranslationService(translationPrefs),
    [translationPrefs],
  )

  const speedReadConfig = useMemo(
    () => resolveAiFeatureConfig({ ai: translationPrefs.ai }, 'speedRead'),
    [translationPrefs.ai],
  )
  const speedReadDocument = useMemo(() => {
    const available =
      loadState === 'ready' &&
      Boolean(html.trim()) &&
      bodySource !== 'blocked' &&
      (bodySource !== 'video' || hasSpeedReadableText(html))
    if (!available) return null
    return {
      id: article.id,
      title: canonicalTitle,
      contentHtml: html,
      profile: 'news' as const,
    }
  }, [article.id, bodySource, canonicalTitle, html, loadState])
  const speedRead = useSpeedRead({ document: speedReadDocument, config: speedReadConfig })
  const {
    available: canSpeedRead,
    open: speedReadOpen,
    state: speedReadState,
    markdown: speedReadMarkdown,
    error: speedReadError,
    partialStore: speedReadPartialStore,
    openPanel: openSpeedRead,
    closePanel: closeSpeedRead,
    retry: retrySpeedRead,
    cancel: cancelSpeedRead,
  } = speedRead

  useEffect(() => {
    if (!overlayCloserRef || !speedReadOpen) return
    const previous = overlayCloserRef.current
    overlayCloserRef.current = () => {
      closeSpeedRead()
      return true
    }
    return () => {
      overlayCloserRef.current = previous
    }
  }, [closeSpeedRead, overlayCloserRef, speedReadOpen])

  const paged = usePagedReader({
    enabled: einkMode,
    articleId: article.id,
    viewportRef: rootRef,
    contentRef: contentMeasureRef,
    measureKey: `${proseHtml.length}:${showTranslation}:${loadState}:${fontScale}`,
    ready: loadState === 'ready',
  })

  const pagedGoPrevRef = useRef(paged.goPrev)
  const pagedGoNextRef = useRef(paged.goNext)
  const pagedHandleTapRef = useRef(paged.handleTap)
  const pagedSyncRef = useRef(paged.syncFromScrollTop)
  const pagedOffsetRef = useRef(paged.currentStartOffset)
  pagedGoPrevRef.current = paged.goPrev
  pagedGoNextRef.current = paged.goNext
  pagedHandleTapRef.current = paged.handleTap
  pagedSyncRef.current = paged.syncFromScrollTop
  pagedOffsetRef.current = paged.currentStartOffset

  const einkGateRef = useRef({ lightbox, commentsOpen, einkMenuOpen, moreMenuOpen, shareSheetOpen })
  einkGateRef.current = { lightbox, commentsOpen, einkMenuOpen, moreMenuOpen, shareSheetOpen }

  useEffect(() => {
    const wasEink = prevEinkRef.current
    if (wasEink === einkMode) return
    prevEinkRef.current = einkMode
    const el = rootRef.current
    if (!el) return

    if (!wasEink && einkMode) {
      const scrollTop = el.scrollTop
      requestAnimationFrame(() => {
        pagedSyncRef.current(scrollTop)
        if (rootRef.current) rootRef.current.scrollTop = 0
      })
      setChromeVisible(true)
      setEinkMenuOpen(false)
      return
    }
    if (wasEink && !einkMode) {
      el.scrollTop = pagedOffsetRef.current()
      setPillVisible(true)
      setEinkMenuOpen(false)
    }
  }, [einkMode])

  useEffect(() => {
    if (!einkMode) return
    const el = rootRef.current
    if (el) el.scrollTop = 0
  }, [einkMode, paged.pageIndex])

  // 墨水屏：捕获阶段处理分区，避免图片/InkImage 先打开大图
  useEffect(() => {
    if (!einkMode) return
    const el = rootRef.current
    if (!el) return

    const onCaptureClick = (event: MouseEvent) => {
      const gate = einkGateRef.current
      if (gate.lightbox || gate.commentsOpen || gate.einkMenuOpen || gate.moreMenuOpen || gate.shareSheetOpen) return
      const target = event.target
      if (!(target instanceof Element)) return

      const interactive = target.closest(
        'a[href], button, input, textarea, select, video, [data-no-page-tap]',
      )
      const isZoomImage = Boolean(target.closest('[aria-label="查看大图"]'))
      if (interactive && !isZoomImage) return

      event.preventDefault()
      event.stopPropagation()

      const rect = el.getBoundingClientRect()
      const zone = pagedHandleTapRef.current(event.clientX - rect.left, rect.width)
      if (zone === 'prev') pagedGoPrevRef.current()
      else if (zone === 'next') pagedGoNextRef.current()
      else setEinkMenuOpen(true)
    }

    el.addEventListener('click', onCaptureClick, true)
    return () => el.removeEventListener('click', onCaptureClick, true)
  }, [einkMode])

  // 墨水屏：音量键翻页（原生）+ 键盘方向键（Web/桌面）
  useEffect(() => {
    if (!einkMode) {
      void setVolumePageTurnEnabled(false)
      return
    }

    let cancelled = false
    let removeNative: (() => void) | undefined

    void setVolumePageTurnEnabled(true)
    void addVolumePageTurnListener((direction) => {
      const gate = einkGateRef.current
      if (gate.lightbox || gate.commentsOpen || gate.einkMenuOpen || gate.moreMenuOpen || gate.shareSheetOpen) return
      if (direction === 'prev') pagedGoPrevRef.current()
      else pagedGoNextRef.current()
    }).then((dispose) => {
      if (cancelled) {
        dispose()
        return
      }
      removeNative = dispose
    })

    const onKeyDown = (event: KeyboardEvent) => {
      const gate = einkGateRef.current
      if (gate.lightbox || gate.commentsOpen || gate.einkMenuOpen || gate.moreMenuOpen || gate.shareSheetOpen) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        pagedGoPrevRef.current()
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault()
        pagedGoNextRef.current()
      }
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKeyDown)
      removeNative?.()
      void setVolumePageTurnEnabled(false)
    }
  }, [einkMode])

  const commentsArticle = useMemo(
    () => ({
      id: article.id,
      title: displayedTitle || article.title,
      sourceId: article.sourceId,
      originUrl: resolvedOriginUrl || article.originUrl,
      neteaseDocId: article.neteaseDocId,
    }),
    [
      article.id,
      article.title,
      article.sourceId,
      article.originUrl,
      article.neteaseDocId,
      displayedTitle,
      resolvedOriginUrl,
    ],
  )

  const isCjkArticle = useMemo(() => {
    const textSample = `${displayedTitle} ${displayedHtml.slice(0, 1500)}`
    return /[\p{Script=Han}\u3040-\u30ff\uac00-\ud7af]/u.test(textSample)
  }, [displayedTitle, displayedHtml])

  useEffect(() => {
    // 翻译过程中正文 HTML 高频替换，跳过表格包裹避免重复 DOM 操作
    if (translationState === 'loading') return
    const root = proseRef.current
    if (!root || loadState !== 'ready') return

    root.querySelectorAll('table').forEach((table) => {
      if (table.parentElement?.hasAttribute('data-reader-horizontal-scroll')) return
      const scroller = document.createElement('div')
      scroller.className = 'reader-table-scroll'
      scroller.setAttribute('data-reader-horizontal-scroll', 'true')
      scroller.setAttribute('role', 'region')
      scroller.setAttribute('aria-label', '可横向滚动的表格')
      table.before(scroller)
      scroller.append(table)
    })
  }, [proseHtml, loadState, translationState])

  useProgressiveImages(
    proseRef,
    proseHtml,
    imageLoading !== 'none' && loadState === 'ready' && translationState !== 'loading',
    {
      autoLoad: imageLoading === 'auto',
      onDeferredPhase,
    },
  )
  const publisherAccess = isPublisherPreviewSource(bodySource) ? PUBLISHER_ACCESS_COPY[bodySource] : undefined
  const sourceLabel = bodySource && BODY_SOURCE_LABELS[bodySource]
  const sourceHint = sourceLabel && fromCache ? `${sourceLabel} · 离线缓存` : sourceLabel

  const isBlockedBody = bodySource === 'blocked'

  /** 出版社地址：只用于「浏览器核对原文」与分享 token 里的正文来源 */
  const originUrl = resolvedOriginUrl || article.originUrl

  const openOriginal = () => {
    if (originUrl) openContentLink(originUrl, {
      returnToReader: true,
      preferSystemBrowser: Boolean(publisherAccess),
    })
  }

  /**
   * 每次打开分享卡片都换一个 salt：微信、WhatsApp 按 URL 缓存链接预览，
   * 同一条链接抓到过旧卡片后不再刷新；换 salt 即换 URL，平台被迫重新抓。
   * 接收端解码时忽略 salt，打开的仍是同一篇。
   */
  const [shareSalt, setShareSalt] = useState(() => newShareSalt())

  /**
   * 分享主链接：站内短链，对方点开在网页版里读全文。
   * token 带原文地址、信源 id、标题与一段导语（后两者供聊天预览卡使用；深链进来的
   * 文章用正文抽取补齐后的真标题，不把「加载中…」编进链接）。
   * 列表摘要为空时（深链打开的文章）用已抽好的正文开头当导语。
   */
  const shareUrl = useMemo(() => {
    if (!originUrl) return ''
    return buildShareUrl(
      sharePayloadFromArticle({ ...laterArticle, originUrl }, { bodyHtml: html }),
      { salt: shareSalt },
    )
  }, [html, laterArticle, originUrl, shareSalt])

  const originHost = useMemo(() => {
    if (!originUrl) return undefined
    try {
      return new URL(originUrl).hostname.replace(/^www\./, '')
    } catch {
      return undefined
    }
  }, [originUrl])

  /** 顶栏「⋯」与墨水屏菜单都收敛到这里：先展示应用内卡片，再交给系统面板 */
  const openShareSheet = useCallback(() => {
    setMoreMenuOpen(false)
    setEinkMenuOpen(false)
    if (!shareUrl) {
      showToast('这篇没有可分享的地址')
      return
    }
    // 再次分享给一条新链接，对方聊天里的预览才会重新抓取
    setShareSalt(newShareSalt())
    setShareSheetOpen(true)
  }, [shareUrl, showToast])

  const shareClipboardText = useCallback(
    () =>
      buildClipboardText({
        title: displayedTitle || article.title,
        url: shareUrl,
        sourceName: article.sourceName,
      }),
    [article.sourceName, article.title, displayedTitle, shareUrl],
  )

  const handleShare = useCallback(async () => {
    setShareSheetOpen(false)
    const result = await shareArticle({
      title: displayedTitle || article.title,
      url: shareUrl,
      sourceName: article.sourceName,
    })
    if (result === 'copied') showToast('系统分享不可用，已复制站内链接')
    else if (result === 'unsupported') showToast('当前环境无法分享，请手动复制链接')
  }, [article.sourceName, article.title, displayedTitle, shareUrl, showToast])

  const handleCopyLink = useCallback(async () => {
    setMoreMenuOpen(false)
    setShareSheetOpen(false)
    if (!shareUrl) return
    showToast(
      (await copyShareText(shareClipboardText()))
        ? '已复制站内分享链接'
        : '复制失败，请手动选中链接',
    )
  }, [shareClipboardText, shareUrl, showToast])

  const handleExportMarkdown = useCallback(async () => {
    setMoreMenuOpen(false)
    if (loadState !== 'ready' || !html.trim()) {
      showToast('正文加载完成后才能导出')
      return
    }

    setExportingMarkdown(true)
    try {
      const markdown = buildArticleMarkdown({
        article,
        title: canonicalTitle,
        html,
        originUrl,
        speedReadMarkdown: speedReadState === 'ready' ? speedReadMarkdown : undefined,
      })
      const result = await exportMarkdownFile(
        markdown,
        markdownFileName(canonicalTitle),
        canonicalTitle,
      )
      if (result === 'downloaded') showToast('Markdown 已下载')
      else if (result === 'shared') showToast('Markdown 已导出')
    } catch {
      showToast('Markdown 导出失败，请重试')
    } finally {
      setExportingMarkdown(false)
    }
  }, [
    article,
    canonicalTitle,
    html,
    loadState,
    originUrl,
    showToast,
    speedReadMarkdown,
    speedReadState,
  ])

  const cancelTranslation = useCallback(() => {
    translationAbortRef.current?.abort()
    translationAbortRef.current = null
    if (partialFrameRef.current) {
      window.cancelAnimationFrame(partialFrameRef.current)
      partialFrameRef.current = 0
    }
    pendingPartialRef.current = null
  }, [])

  const toggleTranslation = async () => {
    if (loadState !== 'ready') return

    // 1. 如果正在翻译中，点击取消本次翻译并切回原文；丢弃半成品，避免之后被当成完整译文直接展示
    if (translationState === 'loading') {
      cancelTranslation()
      setTranslated(null)
      setTranslationState('idle')
      setTranslationError('')
      setShowTranslation(false)
      return
    }

    // 2. 如果已有完整译文且空闲，点击切换菜单打开/关闭
    if (translated && translationState === 'idle') {
      setTranslationMenuOpen((prev) => !prev)
      return
    }

    cancelTranslation()
    const controller = new AbortController()
    translationAbortRef.current = controller
    setTranslationState('loading')
    setTranslationError('')
    setShowTranslation(true)
    setTranslated({ title: article.title, html, compareHtml: html, replaceHtml: html })
    let latestPartial: TranslatedArticleContent | null = null
    try {
      const flushPartial = () => {
        partialFrameRef.current = 0
        const pending = pendingPartialRef.current
        if (!pending || controller.signal.aborted) return
        setTranslated(pending)
      }
      const result = await translationService.translateArticle(
        article.title,
        html,
        { ...translationPrefs, displayMode: 'compare' },
        {
          signal: controller.signal,
          onPartial: (partial) => {
            if (controller.signal.aborted) return
            latestPartial = partial
            // 每帧最多落地一次整篇 HTML，避免 batch 回调把主线程打满
            pendingPartialRef.current = partial
            if (partialFrameRef.current) return
            partialFrameRef.current = window.requestAnimationFrame(flushPartial)
          },
        },
      )
      if (controller.signal.aborted) return
      if (partialFrameRef.current) {
        window.cancelAnimationFrame(partialFrameRef.current)
        partialFrameRef.current = 0
      }
      pendingPartialRef.current = null
      setTranslated(result)
      setShowTranslation(true)
      setTranslationState('idle')
    } catch (error) {
      if (controller.signal.aborted) return
      // 长文中个别段落最终失败时，保留本轮已经成功的译文；失败段仍保持原文。
      if (latestPartial) {
        setTranslated(latestPartial)
        setShowTranslation(true)
      } else {
        setTranslated(null)
        setShowTranslation(false)
      }
      const raw = error instanceof Error ? error.message : '翻译失败'
      setTranslationError(
        raw.includes('MODEL_NOT_DOWNLOADED')
          ? '请先到「我的 → 翻译」下载当前语言包。'
          : raw,
      )
      setTranslationState('error')
    } finally {
      if (translationAbortRef.current === controller) {
        translationAbortRef.current = null
      }
      if (partialFrameRef.current) {
        window.cancelAnimationFrame(partialFrameRef.current)
        partialFrameRef.current = 0
      }
      pendingPartialRef.current = null
    }
  }

  return (
    <div
      ref={shellRef}
      className="editorial-reader-shell reader-swipe-surface absolute inset-0 z-30 flex flex-col bg-ink"
      style={{
        paddingTop: 'var(--sat)',
        paddingBottom: 'var(--sab)',
      }}
    >
      {hudLabel && (
        <div
          className="pointer-events-none absolute left-1/2 top-[40%] z-30 -translate-x-1/2 rounded-full border border-haze bg-ink/92 px-3.5 py-1.5 font-mono text-[12px] text-paper shadow-lg backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          {hudLabel}
        </div>
      )}

      <div
        className="flex min-h-0 flex-1 flex-col bg-ink"
      >
        <header
          data-surface="reader-chrome"
          className={`editorial-reader-toolbar shrink-0 pt-1 pb-1 border-b border-haze/30 bg-ink/90 backdrop-blur-md sticky top-0 z-20 ${
            einkMode && !chromeVisible ? 'hidden' : ''
          }`}
        >
          <div className="page-x lg:px-8 max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
            <button type="button" onClick={onClose} aria-label="返回列表" className="flex h-9 w-9 shrink-0 items-center justify-center hover:text-paper">
              <ArrowLeft size={18} strokeWidth={1.6} className="text-paper" />
            </button>
            <span className="min-w-0 flex-1 truncate text-center font-mono text-[10px] lg:text-[11px] tracking-[0.18em] text-paper-faint">
              {article.sourceName}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={loadState !== 'ready'}
                onClick={() => void toggleTranslation()}
                aria-expanded={translationMenuOpen}
                aria-haspopup="dialog"
                aria-label={
                  translationState === 'loading'
                    ? '取消翻译'
                    : translationState === 'error'
                      ? '重新翻译'
                      : translated
                        ? `译文显示方式（当前：${currentTranslationMode === 'original' ? '原文' : currentTranslationMode === 'compare' ? '双语对照' : '仅显示译文'}）`
                        : '翻译正文'
                }
                className={`flex h-9 items-center gap-1 px-1.5 rounded-lg transition-colors duration-200 disabled:opacity-40 ${
                  translationMenuOpen ? 'bg-paper/10' : 'hover:bg-paper/5'
                }`}
              >
                {translationState === 'loading' ? (
                  <LoaderCircle size={14} strokeWidth={1.7} className="animate-spin text-cinnabar-fg" />
                ) : (
                  <Languages
                    size={14}
                    strokeWidth={1.7}
                    className={showTranslation ? 'text-cinnabar-fg' : 'text-paper-muted'}
                  />
                )}
                <span
                  className={`font-mono text-[10px] tracking-[0.08em] ${
                    showTranslation ? 'text-cinnabar-fg font-medium' : 'text-paper-muted'
                  }`}
                >
                  {translationState === 'loading'
                    ? '翻译中'
                    : translationState === 'error'
                      ? '重试'
                      : !translated
                        ? '翻译'
                        : currentTranslationMode === 'original'
                          ? '原文'
                          : currentTranslationMode === 'compare'
                            ? '双语'
                            : '译文'}
                </span>
                {translated && (
                  <ChevronDown
                    size={11}
                    strokeWidth={2}
                    className={`text-paper-faint transition-transform duration-200 ${
                      translationMenuOpen ? 'rotate-180 text-cinnabar-fg' : ''
                    }`}
                  />
                )}
              </button>
              {canSpeedRead && (
                <button
                  type="button"
                  onClick={openSpeedRead}
                  aria-expanded={speedReadOpen}
                  aria-label={speedReadState === 'loading' ? '速读生成中' : speedReadOpen ? '查看速读' : '打开速读'}
                  className="flex h-9 items-center gap-1 px-1 transition-colors duration-200"
                >
                  {speedReadState === 'loading' ? (
                    <LoaderCircle size={14} strokeWidth={1.7} className="animate-spin text-cinnabar-fg" />
                  ) : (
                    <ScrollText
                      size={14}
                      strokeWidth={1.7}
                      className={speedReadOpen ? 'text-cinnabar-fg' : 'text-paper-muted'}
                    />
                  )}
                  <span
                    className={`font-mono text-[10px] tracking-[0.08em] ${
                      speedReadOpen || speedReadState === 'loading' ? 'text-cinnabar-fg' : 'text-paper-muted'
                    }`}
                  >
                    {speedReadState === 'loading' ? '速读中' : '速读'}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={loadState !== 'ready' || !readAloudDocument?.segments.length}
                onClick={toggleReadAloud}
                aria-label={readAloudBusy ? '暂停朗读' : readAloudCurrent && readAloudState === 'paused' ? '继续朗读' : '朗读文章'}
                aria-pressed={readAloudBusy}
                className="flex h-9 items-center gap-1 px-1 transition-colors duration-200 disabled:opacity-35"
              >
                {readAloudCurrent && readAloudState === 'loading' ? (
                  <LoaderCircle size={14} strokeWidth={1.7} className="animate-spin text-cinnabar-fg" />
                ) : (
                  <Volume2
                    size={14}
                    strokeWidth={1.7}
                    className={readAloudCurrent && readAloudState !== 'idle' ? 'text-cinnabar-fg' : 'text-paper-muted'}
                  />
                )}
                <span
                  className={`hidden font-mono text-[10px] tracking-[0.08em] min-[430px]:inline ${
                    readAloudCurrent && readAloudState !== 'idle' ? 'text-cinnabar-fg' : 'text-paper-muted'
                  }`}
                >
                  {readAloudCurrent && readAloudState === 'loading'
                    ? '准备中'
                    : readAloudBusy
                      ? '暂停'
                      : readAloudCurrent && readAloudState === 'paused'
                        ? '继续'
                        : '朗读'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleToggleLater}
                aria-pressed={saved}
                aria-label={saved ? '取消收藏' : '收藏'}
                className="flex h-9 items-center gap-1 px-1 transition-colors duration-200"
              >
                {saved ? (
                  <BookmarkCheck size={14} strokeWidth={1.7} className="text-cinnabar-fg" />
                ) : (
                  <BookmarkPlus size={14} strokeWidth={1.7} className="text-paper-muted" />
                )}
                <span className={`hidden font-mono text-[10px] tracking-[0.08em] min-[390px]:inline ${saved ? 'text-cinnabar-fg' : 'text-paper-muted'}`}>
                  {saved ? '已收藏' : '收藏'}
                </span>
              </button>
              {canComment && (
                <button
                  type="button"
                  onClick={() => setCommentsOpen(true)}
                  aria-label="查看跟贴与评论"
                  className="flex h-9 items-center gap-1 px-1 text-paper-muted hover:text-cinnabar-fg transition-colors duration-200"
                >
                  <MessageSquare size={14} strokeWidth={1.7} className={commentsOpen ? 'text-cinnabar-fg' : 'text-paper-muted'} />
                  <span className={`font-mono text-[10px] tracking-[0.08em] ${commentsOpen ? 'text-cinnabar-fg' : 'text-paper-muted'}`}>
                    {commentCount != null && commentCount > 0 ? commentCount : '跟贴'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setMoreMenuOpen(true)}
                aria-label="更多操作：分享、复制链接、浏览器核对原文"
                aria-expanded={moreMenuOpen}
                className="flex h-9 w-9 shrink-0 items-center justify-center hover:text-paper"
              >
                <MoreHorizontal
                  size={16}
                  strokeWidth={1.7}
                  className={moreMenuOpen ? 'text-cinnabar-fg' : 'text-paper-muted'}
                />
              </button>
            </div>
          </div>
        </header>

        <ReadAloudBar
          snapshot={readAloud.snapshot}
          activeForArticle={
            readAloudCurrent && readAloud.snapshot.state !== 'idle'
          }
          onStart={() => void readAloud.start(false)}
          onPause={() => void readAloud.pause()}
          onResume={() => void readAloud.resume()}
          onPrevious={() => void readAloud.previous()}
          onNext={() => void readAloud.next()}
          onStop={() => void readAloud.stop()}
        />

        <div className="relative min-h-0 flex-1">
          <div
            ref={rootRef}
            {...{ [SCROLL_SURFACE_ATTR]: '' }}
            data-eink-reader-viewport={einkMode ? '' : undefined}
            onScroll={einkMode ? undefined : handleScroll}
            className={`reader-font-pinch-surface scroll-hidden h-full overflow-x-hidden ${
              einkMode ? 'overflow-hidden' : 'overflow-y-auto'
            }`}
          >
          <div
            className="editorial-reader-column mx-auto w-full max-w-3xl lg:max-w-4xl"
            style={
              einkMode
                ? {
                    transform: `translateY(-${paged.pageOffset}px)`,
                  }
                : undefined
            }
          >
            <div ref={contentMeasureRef}>
            {/* 标题在正文抽取期间就已就位，不随加载状态闪烁；CMS 影视详情面板就绪后由面板承载主标题与元信息 */}
            {!(loadState === 'ready' && catalogDetail) && (
            <div className="editorial-reader-heading page-x lg:px-8 pt-3">
              <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-cinnabar-fg">
                <span className="h-px w-5 bg-cinnabar" aria-hidden />
                {articleRelativeTime(article)}
              </span>
              <h1 className="reader-title mt-3 text-paper">{displayedTitle}</h1>
              {comparing && translated && translated.title && translated.title !== article.title && (
                <p className="reader-title-translation" lang={translationPrefs.targetLanguage}>
                  {translated.title}
                </p>
              )}
              {/* 预留一行高度，正文来源确定后填入，避免标题区抖动 */}
              <p className="mt-3 h-[13px] font-mono text-[10px] leading-[13px] tracking-[0.12em] text-paper-faint">
                {sourceHint}
              </p>
              {isBlockedBody && loadState === 'ready' && (
                <div
                  role="status"
                  className="mt-3.5 rounded-2xl border border-haze bg-ink-raised/80 p-3.5 text-[12.5px] leading-relaxed text-paper-muted"
                >
                  <p className="text-paper">
                    原站正文暂不可读取，目前仅有订阅源摘要，可在浏览器核对原文。
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {(resolvedOriginUrl || article.originUrl) && (
                      <button
                        type="button"
                        onClick={openOriginal}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-cinnabar px-3 py-1.5 font-mono text-[11px] font-medium text-white hover:bg-cinnabar-soft active:scale-95 transition-all"
                      >
                        <Globe size={12} strokeWidth={2} />
                        打开原文
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRetryToken((token) => token + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-haze bg-ink px-3 py-1.5 font-mono text-[11px] text-paper-muted hover:text-paper active:scale-95 transition-all"
                    >
                      <RefreshCw size={12} strokeWidth={2} />
                      重新抽取
                    </button>
                  </div>
                </div>
              )}
              {(showTranslation || translationState === 'loading') && (
                <p className="mt-2 font-mono text-[9.5px] tracking-[0.1em] text-cinnabar-fg">
                  {translationState === 'loading'
                    ? `${translationProviderLabel(translationPrefs.provider)} 正在翻译正文…`
                    : translationState === 'error'
                      ? `${translationProviderLabel(translationPrefs.provider)} · 已保留本轮成功译文`
                    : `${translationProviderLabel(translationPrefs.provider)} · ${translationDisplayModeLabel(translationPrefs.displayMode)} · 已译为${translationLanguageLabel(translationPrefs.targetLanguage)}`}
                </p>
              )}
              {showTranslation && translated?.usedFallback && translationState === 'idle' && (
                <p className="mt-2 font-mono text-[9.5px] tracking-[0.08em] text-paper-faint">
                  未可靠识别原文语言，已按英语翻译
                </p>
              )}
              {translationError && (
                <div
                  role="alert"
                  className="mt-3.5 flex items-start justify-between gap-3 rounded-2xl border border-cinnabar/35 bg-cinnabar/10 p-3.5 text-[12px] leading-relaxed text-cinnabar-fg shadow-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium">{translationError}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTranslationState('idle')
                          setTranslationError('')
                          void toggleTranslation()
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-cinnabar/50 bg-cinnabar/15 px-2.5 py-1 font-mono text-[11px] font-medium text-cinnabar-fg hover:bg-cinnabar/25 active:scale-95 transition-all"
                      >
                        <RefreshCw size={11} strokeWidth={2} />
                        重试翻译
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          // 保留的只是半篇译文：回原文后清掉，下次点「翻译」重新走一遍
                          //（已成功段由 Provider 缓存秒回），不能被当成完整译文直接展示。
                          setTranslated(null)
                          setShowTranslation(false)
                          setTranslationError('')
                          setTranslationState('idle')
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-haze bg-ink-raised px-2.5 py-1 font-mono text-[11px] text-paper-muted hover:text-paper active:scale-95 transition-all"
                      >
                        显示原文
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTranslationError('')}
                    aria-label="关闭翻译错误提示"
                    className="shrink-0 -mr-1 -mt-1 rounded-lg p-1 text-cinnabar-fg/70 hover:bg-cinnabar/20 hover:text-cinnabar-fg active:scale-95 transition-all"
                  >
                    <X size={15} strokeWidth={2} />
                  </button>
                </div>
              )}
            </div>
            )}

            {showStandaloneCover && coverUrl && article.contentType !== 'video' && !(loadState === 'ready' && catalogDetail) && (
              <div className="editorial-reader-cover mt-5 page-x lg:px-8">
                <InkImage
                  src={coverUrl}
                  deferLoad={imageLoading === 'tap'}
                  eager
                  collapseOnError
                  className="h-[220px] w-full sm:h-[300px] md:h-[380px] lg:h-[420px] rounded-xl overflow-hidden"
                  onOpen={
                    einkMode ? undefined : (src) => setLightbox(collectImageGallery(proseRef.current, { src, alt: article.title }))
                  }
                />
              </div>
            )}

            {useOriginSurface && (feedEmbeddedPlayerUrl || resolvedOriginUrl || article.originUrl) && (
              <OriginPlayerSurface
                pageUrl={feedEmbeddedPlayerUrl || resolvedOriginUrl || article.originUrl!}
                userAgent={pageUserAgentForArticle(article, customSources)}
                referrer={resolvedOriginUrl || article.originUrl || feedEmbeddedPlayerUrl}
                title={article.title}
                poster={articlePoster}
                openOriginal={openOriginal}
                closeHandleRef={originPlayerCloseRef}
                suppressResourceFab={speedReadOpen}
                autoUseReader
              />
            )}

            {!useOriginSurface && article.contentType === 'video' && !article.videoUrl && loadState === 'loading' && (
              <div data-reader-block className="page-x mt-5">
                <VideoSniffPlaceholder state="sniffing" poster={articlePoster} />
              </div>
            )}

            {!useOriginSurface && article.contentType === 'video' && article.videoUrl && loadState === 'ready' && !/<video\b/i.test(displayedHtml) && (
              <div data-reader-block className="page-x mt-5">
                <InkVideoPlayer
                  src={article.videoUrl}
                  poster={articlePoster}
                  title={article.title}
                  sourcePage={resolvedOriginUrl || article.originUrl}
                  suppressResourceFab={speedReadOpen}
                  onRefreshSource={() => setRetryToken((value) => value + 1)}
                  deferLoad={!autoLoadMedia}
                  onUnlocked={() => {
                    if (article.videoUrl) {
                      setUnlockedMediaUrls((prev) =>
                        prev.includes(article.videoUrl!) ? prev : [...prev, article.videoUrl!],
                      )
                    }
                  }}
                />
              </div>
            )}

            {article.audioUrl && loadState === 'ready' && !/<audio\b/i.test(displayedHtml) && (
              <div data-reader-block className="page-x mt-5">
                <InkAudioPlayer
                  src={article.audioUrl}
                  title={article.title}
                  deferLoad={!autoLoadMedia}
                  onUnlocked={() => {
                    if (article.audioUrl) {
                      setUnlockedMediaUrls((prev) =>
                        prev.includes(article.audioUrl!) ? prev : [...prev, article.audioUrl!],
                      )
                    }
                  }}
                />
              </div>
            )}

            <div className="editorial-reader-main page-x pt-6" style={{ paddingBottom: '40px' }}>
              {loadState === 'loading' && <ReaderSkeleton />}

              {loadState === 'error' && (
                <div className="rounded-2xl border border-haze bg-ink-raised/80 px-5 py-6">
                  <p className="font-display text-[20px] text-paper">正文暂时未能展开</p>
                  <p className="mt-2 text-[13px] leading-relaxed text-paper-muted">
                    {error || '网络或站点限制导致抽取失败。可重试，或在浏览器打开原文。'}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setRetryToken((value) => value + 1)}
                      className="inline-flex items-center gap-2 rounded-full border border-cinnabar/50 bg-cinnabar/15 px-4 py-2.5 text-[13px] text-paper"
                    >
                      <RefreshCw size={14} strokeWidth={1.7} className="text-cinnabar-fg" />
                      重新抽取正文
                    </button>
                    {(resolvedOriginUrl || article.originUrl) && (
                      <button
                        type="button"
                        onClick={openOriginal}
                        className="inline-flex items-center gap-2 rounded-full border border-haze px-4 py-2.5 text-[13px] text-paper-muted"
                      >
                        <Globe size={14} strokeWidth={1.7} />
                        浏览器打开原文
                      </button>
                    )}
                  </div>
                </div>
              )}

              {loadState === 'ready' && (
                <>
                  {catalogDetail && (
                    <div data-reader-block className="mb-5">
                      <CmsCinemaDetailPanel
                        detail={catalogDetail}
                        currentUrl={resolvedOriginUrl || article.originUrl}
                        fallbackTitle={displayedTitle}
                        fallbackPoster={articlePoster}
                        onOpenOriginal={openOriginal}
                        onOpenEpisode={(ep) => {
                          const baseTitle = catalogDetail.meta.title || displayedTitle || article.title
                          recordCmsWatch({
                            sourceId: article.sourceId,
                            originUrl: catalogDetail.pageUrl || resolvedOriginUrl || article.originUrl || ep.url,
                            title: baseTitle,
                            image: catalogDetail.meta.poster || articlePoster,
                            episodeUrl: ep.url,
                            episodeTitle: ep.title,
                          })
                          if (onOpenRelated) {
                            onOpenRelated({
                              ...articleFromRelatedLink(
                                article,
                                ep.url,
                                `${baseTitle} · ${ep.title}`,
                                catalogDetail.meta.poster || articlePoster,
                              ),
                              contentType: 'video',
                            })
                          } else {
                            openContentLink(ep.url)
                          }
                        }}
                        onOpenRelatedItem={(item) => {
                          if (onOpenRelated) {
                            onOpenRelated(
                              articleFromRelatedLink(
                                article,
                                item.originUrl,
                                item.title,
                                item.image,
                              ),
                            )
                          } else {
                            openContentLink(item.originUrl)
                          }
                        }}
                      />
                    </div>
                  )}
                  <ArticleProseHtml
                    innerRef={proseRef}
                    html={proseHtml}
                    lang={isCjkArticle ? 'zh' : 'en'}
                    className={`reader-prose ${catalogDetail ? 'has-cinema-panel ' : ''}${
                      showTranslation && translationState === 'loading'
                        ? 'translation-pending'
                        : showTranslation && translationState === 'error'
                          ? 'translation-failed'
                          : ''
                    }`}
                  />
                  <InlineArticleVideos
                    rootRef={proseRef}
                    html={proseHtml}
                    enabled={loadState === 'ready' && translationState !== 'loading'}
                    fallbackTitle={displayedTitle}
                    sourcePage={resolvedOriginUrl || article.originUrl}
                    onRefreshSource={() => setRetryToken((value) => value + 1)}
                    deferLoad={!autoLoadMedia}
                    onUnlocked={onUnlockedMedia}
                    fullscreenHandleRef={videoFullscreenRef}
                    suppressResourceFab={speedReadOpen}
                  />
                  <InlineArticleAudio
                    rootRef={proseRef}
                    html={proseHtml}
                    enabled={loadState === 'ready' && translationState !== 'loading'}
                    fallbackTitle={displayedTitle}
                    deferLoad={!autoLoadMedia}
                    onUnlocked={onUnlockedMedia}
                  />
                  <InlineYoutubeEmbeds
                    rootRef={proseRef}
                    html={proseHtml}
                    enabled={loadState === 'ready' && translationState !== 'loading'}
                    fallbackTitle={displayedTitle}
                    sourcePage={resolvedOriginUrl || article.originUrl}
                    deferLoad={!autoLoadMedia || imageLoading === 'none'}
                    showThumbnail={imageLoading === 'auto'}
                    unlockedUrls={unlockedSet}
                    onUnlocked={onUnlockedMedia}
                    fullscreenHandleRef={videoFullscreenRef}
                    suppressResourceFab={speedReadOpen}
                  />
                </>
              )}

              {loadState === 'ready' && (
                <div data-reader-block className="mt-8">
                  <div className="h-px w-full bg-haze" />
                  {publisherAccess && (
                    <aside
                      aria-labelledby="publisher-access-heading"
                      className="mt-5 rounded-2xl border border-haze bg-ink-raised/80 p-4 text-[13px] leading-relaxed text-paper-muted"
                    >
                      <div className="flex items-start gap-3">
                        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-cinnabar/10 text-cinnabar-fg">
                          <LockKeyhole size={17} strokeWidth={1.7} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h2 id="publisher-access-heading" className="font-semibold text-paper">{publisherAccess.title}</h2>
                          <p className="mt-1">{publisherAccess.description}</p>
                        </div>
                      </div>
                      {originUrl && (
                        <button
                          type="button"
                          onClick={openOriginal}
                          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-haze bg-ink px-3 font-medium text-cinnabar-fg transition-colors hover:border-cinnabar/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cinnabar"
                        >
                          <Globe size={15} strokeWidth={1.7} aria-hidden="true" />
                          {publisherAccess.action}
                        </button>
                      )}
                    </aside>
                  )}
                  {originUrl && bodySource === 'readability' && (
                    <button
                      type="button"
                      onClick={openOriginal}
                      className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-cinnabar-fg hover:underline"
                    >
                      <Globe size={15} strokeWidth={1.7} aria-hidden="true" />
                      查看原文
                    </button>
                  )}
                  <p className="mt-4 font-mono text-[10px] leading-relaxed text-paper-faint">
                    来源 {article.sourceName}
                    <br />
                    {resolvedOriginUrl || article.originUrl || '原文地址缺失'}
                  </p>
                </div>
              )}

              {loadState === 'ready' && canComment && (
                <div data-reader-block className="mt-8">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setCommentsOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setCommentsOpen(true)
                    }}
                    className="group flex w-full cursor-pointer items-center justify-between rounded-2xl border border-haze bg-ink-raised/80 p-4.5 transition hover:border-cinnabar/50 hover:bg-ink-raised"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-cinnabar/15 text-cinnabar-fg group-hover:bg-cinnabar group-hover:text-white transition">
                        <MessageSquare size={20} />
                      </div>
                      <div className="min-w-0 text-left">
                        <h3 className="text-[14px] font-semibold text-paper group-hover:text-cinnabar-fg transition">
                          网友精彩跟贴与讨论
                        </h3>
                        <p className="mt-0.5 font-mono text-[11px] text-paper-faint truncate">
                          {commentCount != null && commentCount > 0
                            ? `共 ${commentCount} 条跟贴互动 · 点击展开热评与盖楼`
                            : '点击展开网友观点与最新讨论'}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-haze bg-ink px-3 py-1.5 font-mono text-[11px] font-medium text-paper-muted group-hover:border-cinnabar/40 group-hover:text-cinnabar-fg transition">
                      展开讨论 →
                    </span>
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
          </div>
          {!einkMode && <ReaderScrollIndicator targetRef={rootRef} />}
        </div>


      {einkMode && loadState === 'ready' && !einkMenuOpen && (
        <div
          data-surface="reader-chrome"
          className={`shrink-0 border-t border-haze/40 bg-ink pt-1.5 pb-4`}
        >
          <p className="text-center font-mono text-[11px] tracking-[0.12em] text-paper-faint">
            {paged.pageIndex + 1} / {Math.max(paged.pages.length, 1)}
          </p>
        </div>
      )}
      </div>

      {einkMode && (
        <EinkReaderMenu
          open={einkMenuOpen}
          pageIndex={paged.pageIndex}
          pageCount={paged.pages.length}
          fontScale={fontScale}
          saved={saved}
          translating={translationState === 'loading'}
          showTranslation={showTranslation}
          translationMode={currentTranslationMode}
          onClose={() => setEinkMenuOpen(false)}
          onFontScale={(next) => onTypographyChange?.({ fontScale: next })}
          onJumpPage={(index) => paged.setPageIndex(index)}
          onToggleTranslation={() => {
            if (translationState === 'loading') {
              cancelTranslation()
              setTranslated(null)
              setTranslationState('idle')
              setTranslationError('')
              setShowTranslation(false)
              return
            }
            if (!translated) {
              void toggleTranslation()
              return
            }
            if (currentTranslationMode === 'compare') {
              handleSelectTranslationMode('replace')
            } else if (currentTranslationMode === 'replace') {
              handleSelectTranslationMode('original')
            } else {
              handleSelectTranslationMode('compare')
            }
          }}
          onToggleLater={handleToggleLater}
          onShare={openShareSheet}
          onBackToList={onClose}
          onOpenSettings={() => {
            setEinkMenuOpen(false)
            onOpenSettings?.()
          }}
        />
      )}

      <ReaderMoreMenu
        open={moreMenuOpen}
        hasOriginUrl={Boolean(originUrl)}
        canExportMarkdown={loadState === 'ready' && Boolean(html.trim())}
        exportingMarkdown={exportingMarkdown}
        onClose={() => setMoreMenuOpen(false)}
        onShare={openShareSheet}
        onCopyLink={() => void handleCopyLink()}
        onExportMarkdown={() => void handleExportMarkdown()}
        onOpenOriginal={() => {
          setMoreMenuOpen(false)
          openOriginal()
        }}
        onReextract={() => {
          setMoreMenuOpen(false)
          setRetryToken((token) => token + 1)
        }}
      />

      <ReaderTranslationMenu
        open={translationMenuOpen}
        onClose={() => setTranslationMenuOpen(false)}
        currentMode={currentTranslationMode}
        onSelectMode={handleSelectTranslationMode}
        translationPrefs={translationPrefs}
        resolvedSourceLanguage={translated?.resolvedSourceLanguage}
        hasError={translationState === 'error'}
        errorMessage={translationError}
        onRetry={() => {
          setTranslationMenuOpen(false)
          void toggleTranslation()
        }}
        onOpenSettings={() => {
          setTranslationMenuOpen(false)
          onOpenTranslationSettings?.()
        }}
      />

      <ShareArticleSheet
        open={shareSheetOpen}
        title={displayedTitle || article.title}
        sourceName={article.sourceName}
        summary={article.summary}
        publishedAt={article.publishedAt}
        hasRealDate={article.hasRealDate}
        shareUrl={shareUrl}
        originHost={originHost}
        onClose={() => setShareSheetOpen(false)}
        onShare={() => void handleShare()}
        onCopy={() => void handleCopyLink()}
      />

      {/* 分享卡片占满底部，reader 级悬浮件一律让位，避免压住「复制链接 / 分享」 */}
      {(toast || resumedPosition) && !shareSheetOpen && (
        <div
          className="pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4 safe-bottom-20"
          role="status"
          aria-live="polite"
        >
          {toast ? (
            <span className="rounded-full border border-haze bg-ink/95 px-3.5 py-2 font-mono text-[11.5px] text-paper shadow-xl backdrop-blur-md">
              {toast}
            </span>
          ) : (
            <span className="pointer-events-auto flex items-center gap-2 rounded-full border border-haze bg-ink/95 px-3.5 py-2 font-mono text-[11.5px] text-paper shadow-xl backdrop-blur-md">
              已回到上次阅读位置
              <button
                type="button"
                onClick={() => {
                  const el = rootRef.current
                  if (el) el.scrollTop = 0
                  forgetReadingPosition(article.id)
                  setResumedPosition(false)
                }}
                className="text-cinnabar-fg underline-offset-2 hover:underline"
              >
                回到开头
              </button>
              <button
                type="button"
                onClick={() => setResumedPosition(false)}
                aria-label="关闭提示"
                className="text-paper-faint hover:text-paper"
              >
                <X size={13} strokeWidth={2} />
              </button>
            </span>
          )}
        </div>
      )}

      {/* 正文内悬浮翻译模式切换胶囊（大拇指触手可及，0ms 瞬间切换） */}
      {translated && !einkMode && !translationBarDismissed && (
        <ReaderTranslationBar
          visible={
            pillVisible &&
            !translationMenuOpen &&
            !commentsOpen &&
            !shareSheetOpen &&
            !speedReadOpen &&
            !lightbox
          }
          currentMode={currentTranslationMode}
          onSelectMode={handleSelectTranslationMode}
          onDismiss={() => setTranslationBarDismissed(true)}
        />
      )}

      {/* 底部右下角悬浮跟贴胶囊（随时一触即达） */}
      {canComment && !commentsOpen && !shareSheetOpen && !einkMode && !speedReadOpen && !moreMenuOpen && !translationMenuOpen && !lightbox && (
        <div
          className={`fixed right-4 z-40 transition-all duration-300 pointer-events-auto safe-bottom-20 ${
            (einkMode ? chromeVisible : pillVisible)
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-6 scale-90 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={() => setCommentsOpen(true)}
            aria-label="查看跟贴讨论"
            className="group flex items-center gap-2 rounded-full border border-haze bg-ink/95 px-3.5 py-2 text-paper shadow-xl shadow-black/35 backdrop-blur-md transition hover:scale-105 hover:border-cinnabar/60 active:scale-95"
          >
            <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-cinnabar/15 text-cinnabar-fg group-hover:bg-cinnabar group-hover:text-white transition">
              <MessageSquare size={13} strokeWidth={2} />
            </div>
            <span className="font-mono text-[12px] font-medium tracking-[0.03em] text-paper">
              {commentCount != null && commentCount > 0 ? (
                <>
                  <span className="text-cinnabar-fg font-semibold">{commentCount}</span> 跟贴
                </>
              ) : (
                '看跟贴'
              )}
            </span>
          </button>
        </div>
      )}

      {imageLoading !== 'none' && lightbox && (
        <ImageLightbox
          {...lightbox.items[lightbox.index]}
          items={lightbox.items}
          index={lightbox.index}
          total={lightbox.items.length}
          onSelect={(index) => setLightbox((state) => state ? { ...state, index } : state)}
          onPrevious={lightbox.index > 0 ? () => setLightbox((state) => state ? { ...state, index: state.index - 1 } : state) : undefined}
          onNext={lightbox.index < lightbox.items.length - 1 ? () => setLightbox((state) => state ? { ...state, index: state.index + 1 } : state) : undefined}
          onClose={() => setLightbox(null)}
          overlayCloserRef={overlayCloserRef}
        />
      )}

      <CommentsDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        article={commentsArticle}
      />

      <AiSpeedReadPanel
        open={speedReadOpen}
        state={speedReadState}
        partialStore={speedReadPartialStore}
        error={speedReadError}
        model={speedReadConfig.model}
        articleTitle={canonicalTitle}
        sourceName={article.sourceName}
        sourceLabel={article.sourceLabel}
        originUrl={originUrl}
        onClose={closeSpeedRead}
        onRetry={retrySpeedRead}
        onCancel={cancelSpeedRead}
      />
    </div>
  )
}

const SKELETON_LINES = [92, 100, 88, 96, 74, 100, 90, 66]

const ArticleProseHtml = memo(function ArticleProseHtml({
  html,
  lang,
  className,
  innerRef,
}: {
  html: string
  lang: 'zh' | 'en'
  className: string
  innerRef: RefObject<HTMLDivElement | null>
}) {
  return (
    <div
      ref={innerRef}
      data-reader-block
      data-article-lang={lang}
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
})

function ReaderSkeleton() {
  return (
    <div aria-hidden>
      <div className="flex items-center gap-2 pb-6 font-mono text-[10px] tracking-[0.2em] text-paper-faint">
        <span
          className="block h-1.5 w-1.5 rounded-full bg-cinnabar"
          style={{ animation: 'ink-pulse 1.4s var(--ease-ink) infinite' }}
        />
        正在展开正文
      </div>

      <div className="space-y-3.5">
        {SKELETON_LINES.map((width, index) => (
          <div
            key={index}
            className="ink-shimmer h-3 rounded-full"
            style={{ width: `${width}%`, animationDelay: `${index * 80}ms` }}
          />
        ))}
      </div>
    </div>
  )
}
