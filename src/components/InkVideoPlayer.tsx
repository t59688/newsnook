import { useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type Hls from 'hls.js'
import {
  AlertCircle,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCw,
  Ellipsis,
  RotateCcw,
  Cast,
  ChevronLeft,
  PictureInPicture2,
  ListVideo,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { VideoSessionManagerContext, useHasGlobalVideoSurface, useVideoPresentation } from '../features/floatingVideo/context'
import type { VideoSessionManager } from '../features/floatingVideo/session'
import { useBrowserDialogFocus } from '../features/browser/useBrowserDialogFocus'

import { PlayerBattery, PlayerClock, MiniProgress } from './inkVideoPlayer/PlayerReadouts'
import { useTimelineValue } from './inkVideoPlayer/useTimelineValue'
import {
  browserMediaProxyUrl,
  needsMediaHotlinkBypass,
} from '../lib/mediaFetch'
import { setNativeFullScreen } from '../lib/nativeChrome'
import { recoverAppScrollSurfaces } from '../lib/gestureStyles'
import { getVideoStatusMessage } from '../lib/videoStatus'
import {
  createBrightnessControl,
  createVolumeControl,
  lockVideoScreenOrientation,
  setVideoFullscreen,
  unlockVideoScreenOrientation,
  type LevelControl,
} from '../lib/deviceMediaControls'
import {
  clampLevel,
  clampSeekTarget,
  clampVideoPan,
  isThumbZone,
  levelOffset,
  normalizeVideoRotation,
  pinchScale,
  resolveGesture,
  seekOffsetSeconds,
  videoPointForRotation,
  videoSurfaceForRotation,
} from '../lib/videoGestures'
import { Capacitor } from '@capacitor/core'
import {
  collectPlaybackOrigins,
  nativeStreamProxyUrl,
  prepareNativeMediaPlayback,
  releaseNativeMediaPlayback,
  renewNativeMediaPlayback,
} from '../features/mediaSniffer/native'
import type { MediaResourceDescriptor } from '../features/mediaSniffer/types'
import {
  applyPlaybackRate,
  BOOST_RATE,
  DEFAULT_VIDEO_VIEW,
  defaultRotationMode,
  DOUBLE_TAP_MS,
  formatTime,
  hasPlaybackRate,
  HUD_LINGER_MS,
  IDLE_GESTURE,
  LONG_PRESS_MS,
  nextRotationMode,
  PLAYBACK_RATES,
  playableFormatForUrl,
  ROTATION_MODE_LABEL,
  TAP_SLOP_PX,
  type GestureHud,
  type GestureState,
  type PinchState,
  type PlayableFormat,
  type RotationMode,
  type VideoViewState,
} from './inkVideoPlayer/playback'
import {
  liveResourceChoices,
  playbackCheckpoint,
  playbackHeadersKey,
  playbackIdentity,
  type PlaybackCheckpoint,
} from './inkVideoPlayer/lifecycle'
import { log } from '../lib/logger'
import { createHlsRecovery } from './inkVideoPlayer/hlsRecovery'
import { hlsPlaybackConfig } from './inkVideoPlayer/hlsPlaybackConfig'
import { CastOverlay } from './inkVideoPlayer/CastOverlay'
import { GestureHudOverlay } from './inkVideoPlayer/GestureHudOverlay'
import {
  MediaResourceOverlay,
  MediaResourcePageProvider,
  MediaResourceScreen,
} from './inkVideoPlayer/MediaResourceOverlay'
import { PlayerTitle } from './inkVideoPlayer/PlayerTitle'
import { PlayerSourceSheet } from './inkVideoPlayer/PlayerSourceSheet'
import { useHardwareBackLayer } from '../hooks/useHardwareBackLayer'
import { PlayerActionPanel } from './inkVideoPlayer/PlayerActionPanel'
import { animateStage, waitForStage } from './inkVideoPlayer/stageMotion'
import { PlayerRotationMenu } from './inkVideoPlayer/PlayerRotationMenu'
import { useCastControls } from './inkVideoPlayer/useCastControls'

export interface InkVideoPlayerProps {
  src: string
  poster?: string
  title?: string
  format?: PlayableFormat
  sourcePage?: string
  requestHeaders?: Record<string, string>
  extraUrls?: string[]
  resources?: MediaResourceDescriptor[]
  deferLoad?: boolean
  /** Explicit player handoff carries play intent; ordinary article videos remain paused. */
  autoPlay?: boolean
  onUnlocked?: () => void
  onRefreshSource?: () => void
  onPlaybackError?: () => void
  /** 宿主页面（阅读器）读取该句柄，让系统返回键在全屏时先退出全屏而不是关文章 */
  fullscreenHandleRef?: MutableRefObject<InkVideoPlayerFullscreenHandle | null>
  /** 可选外部控制句柄：允许宿主工具栏复用播放器自身的全屏方向锁定与 DLNA 投屏 */
  controlRef?: MutableRefObject<InkVideoPlayerControlHandle | null>
  /** 独立嗅探播放页等贴边容器：去除播放器外框圆角与描边 */
  frameless?: boolean
  /** Keep the Android browser viewport stable for explicit fullscreen orientations. */
  rotateStage?: boolean
  /** 为 false 时仅内嵌切换资源，不打开独立媒体页（媒体页内嵌播放器用） */
  mediaPageHost?: boolean
  /** 阅读器浮层（如 AI 速读）打开时隐藏嗅探 FAB */
  suppressResourceFab?: boolean
  /** Keep this player's overlays within its owning modal; detached sessions release the owner. */
  overlayContainer?: HTMLElement
}
type Props = InkVideoPlayerProps

type MediaResourcePageState = {
  active: MediaResourceDescriptor
  resources: MediaResourceDescriptor[]
}

/** 宿主页面可读取的全屏句柄：immersive 表示当前是否全屏，exit 请求退出全屏。 */
export interface InkVideoPlayerFullscreenHandle {
  immersive: boolean
  exit: () => void
}

/** 宿主工具区可复用的播放器控制句柄（不改变播放器自身交互与状态机）。 */
export interface InkVideoPlayerControlHandle {
  enterFullscreen: (orientation?: 'portrait' | 'landscape') => Promise<void>
  openCast: () => void
}

/**
 * 墨砚阅读器视频：单一自定义控件（播放 / 进度 / 倍速 / 静音 / 全屏）。
 * 不使用原生 controls，避免与自定义 UI 叠出多个播放键。
 *
 * 手势分两套：
 * - 内嵌：单击切换控件、双击左右各 ±10s、长按临时 2.5 倍速。
 * - 全屏：下半屏（拇指区）横滑调进度、左下竖滑调亮度、右下竖滑调音量，
 *   双击专职播放 / 暂停；上半屏与内嵌一致。
 * - 通用：双指缩放与双指拖动画面；放大后单指手势仍可调进度 / 亮度 / 音量；顶部按钮旋转 / 还原画面。
 */
export function InkVideoPlayer(props: Props) {
  const manager = useContext(VideoSessionManagerContext)
  return manager ? <ManagedInkVideoSlot props={props} manager={manager} /> : <InkVideoPlayerRuntime {...props} />
}

function ManagedInkVideoSlot({ props, manager }: { props: Props; manager: VideoSessionManager }) {
  const slotRef = useRef<HTMLDivElement>(null)
  const key = useId()
  const [revision, setRevision] = useState(0)
  const id = `${key}:${playbackIdentity(props.src, props.format)}:${revision}`
  const ownerRef = useRef<symbol | null>(null)
  const sessions = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot)
  const session = sessions.find(item => item.id === id)
  const initialProps = useRef(props)
  initialProps.current = props
  useLayoutEffect(() => {
    const owner = manager.register(id, initialProps.current, slotRef.current!)
    const fullscreenHandle = initialProps.current.fullscreenHandleRef
    const controlHandle = initialProps.current.controlRef
    ownerRef.current = owner
    return () => {
      manager.detach(id, owner)
      if (fullscreenHandle) fullscreenHandle.current = null
      if (controlHandle) controlHandle.current = null
    }
  }, [id, manager])
  useLayoutEffect(() => {
    if (ownerRef.current) manager.update(id, ownerRef.current, props)
  }, [id, manager, props])
  return <div data-reader-block="" data-video-session-slot="" ref={slotRef}>
    {session && session.mode !== 'inline' && <div className="reader-video-aspect flex flex-col items-center justify-center gap-3 rounded-xl border border-haze bg-ink-raised text-paper-muted">
      <PictureInPicture2 size={24} />
      <span className="text-[12px]">正在悬浮播放</span>
      <button type="button" className="rounded-lg border border-haze px-3 py-2 text-[12px]" onClick={() => manager.restore(id)}>恢复到此处</button>
    </div>}
    {!session && ownerRef.current && <button type="button" className="reader-video-aspect w-full rounded-xl border border-haze bg-ink-raised text-paper-muted" onClick={() => setRevision(value => value + 1)}>视频已关闭 · 点击重新加载</button>}
  </div>
}

/** Runtime ownership belongs to the application Host when a Provider exists. */
export function InkVideoPlayerRuntime({
  src,
  poster,
  title,
  format,
  sourcePage,
  requestHeaders,
  extraUrls,
  resources,
  deferLoad,
  autoPlay = false,
  onUnlocked,
  onRefreshSource,
  onPlaybackError,
  fullscreenHandleRef,
  controlRef,
  frameless = false,
  rotateStage = false,
  mediaPageHost = true,
  suppressResourceFab = false,
  overlayContainer,
}: Props) {
  const presentation = useVideoPresentation()
  const [allowed, setAllowed] = useState(!deferLoad)
  const [selectedResource, setSelectedResource] = useState<MediaResourceDescriptor | null>(null)
  const [mediaPage, setMediaPage] = useState<MediaResourcePageState | null>(null)
  const mediaPageRef = useRef(mediaPage)
  mediaPageRef.current = mediaPage
  const innerFullscreenRef = useRef<InkVideoPlayerFullscreenHandle | null>(null)

  const openMediaResourcePage = useCallback((
    resource: MediaResourceDescriptor,
    resourceList: MediaResourceDescriptor[],
  ) => {
    if (presentation) {
      setSelectedResource(resource)
      presentation.openPage()
      return
    }
    setMediaPage({ active: resource, resources: resourceList })
  }, [presentation])

  const syncHostFullscreenHandle = useCallback(() => {
    if (!fullscreenHandleRef || !mediaPageHost) return
    const inner = innerFullscreenRef.current
    fullscreenHandleRef.current = {
      immersive: !!mediaPageRef.current || (inner?.immersive ?? false),
      exit: () => {
        if (mediaPageRef.current) {
          setMediaPage(null)
          return
        }
        inner?.exit()
      },
    }
  }, [fullscreenHandleRef, mediaPageHost])

  const onInnerFullscreenChange = useCallback(() => {
    syncHostFullscreenHandle()
  }, [syncHostFullscreenHandle])

  useEffect(() => {
    syncHostFullscreenHandle()
  }, [syncHostFullscreenHandle, mediaPage])

  const resourceOptions = useMemo<MediaResourceDescriptor[]>(() => {
    if (resources?.length) return resources
    return [{
      id: `direct:${src}`,
      type: playableFormatForUrl(src, format),
      url: src,
      pageUrl: sourcePage || '',
      score: 0,
      videoTracks: [],
      audioTracks: [],
      subtitles: [],
      drm: false,
      drmKeySystems: [],
      requestHeaders,
      relatedUrls: extraUrls,
    }]
  }, [extraUrls, format, requestHeaders, resources, sourcePage, src])

  // Live sniffing refreshes the resource list while the chosen video is playing.
  // Reset the user's selection only when the source itself changes.
  useEffect(() => {
    setSelectedResource(null)
    setMediaPage(null)
  }, [src])

  useEffect(() => {
    if (!deferLoad) setAllowed(true)
  }, [deferLoad])

  if (!allowed) {
    return (
      <div
        data-no-page-tap=""
        data-reader-block
        role="button"
        tabIndex={0}
        className="reader-deferred-host reader-video-aspect"
        onClick={() => {
          setAllowed(true)
          onUnlocked?.()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setAllowed(true)
            onUnlocked?.()
          }
        }}
      >
        <span className="reader-deferred-label">点击加载视频</span>
      </div>
    )
  }

  const active = selectedResource
  const activeExtraUrls = Array.from(new Set([
    ...(active?.relatedUrls ?? []),
    ...(extraUrls ?? []),
  ]))
  const activeFormat = playableFormatForUrl(active?.url || src, active?.type || format)
  // Keep the React runtime mounted across source changes. Its media effect
  // already tears down/recreates the decoder; remounting the component would
  // unexpectedly exit fullscreen and discard the user's presentation mode.
  const player = (
    <InkVideoPlayerReady
      autoPlay={autoPlay}
      src={active?.url || src}
      poster={poster}
      title={title}
      format={activeFormat}
      sourcePage={active?.pageUrl || sourcePage}
      requestHeaders={active?.requestHeaders || requestHeaders}
      extraUrls={activeExtraUrls.length ? activeExtraUrls : undefined}
      resources={liveResourceChoices(resourceOptions, active)}
      onSelectResource={setSelectedResource}
      onRefreshSource={onRefreshSource}
      onPlaybackError={onPlaybackError}
      fullscreenHandleRef={mediaPageHost ? innerFullscreenRef : fullscreenHandleRef}
      controlRef={controlRef}
      frameless={frameless}
      rotateStage={rotateStage}
      onFullscreenChange={mediaPageHost ? onInnerFullscreenChange : undefined}
      suppressResourceFab={suppressResourceFab}
      overlayContainer={overlayContainer}
    />
  )

  if (!mediaPageHost) return player

  const mediaPageResources = mediaPage
    ? liveResourceChoices(resources?.length ? resources : mediaPage.resources, mediaPage.active)
    : []
  const mediaPageExtraUrls = mediaPage
    ? Array.from(new Set([
        ...(mediaPage.active.relatedUrls ?? []),
        ...(extraUrls ?? []),
      ]))
    : undefined

  return (
    <>
      <MediaResourcePageProvider open={openMediaResourcePage}>
        {mediaPage ? (
          <div className="reader-video-aspect w-full bg-[#0c0d10]" aria-hidden data-reader-block />
        ) : (
          player
        )}
      </MediaResourcePageProvider>
      {mediaPage && typeof document !== 'undefined' && createPortal(
        <MediaResourceScreen
          title={title}
          resources={mediaPageResources}
          activeResource={mediaPage.active}
          onClose={() => setMediaPage(null)}
          onSelect={(resource) => {
            setMediaPage((current) => current ? { ...current, active: resource } : current)
          }}
        >
          <InkVideoPlayerRuntime
            mediaPageHost={false}
            src={mediaPage.active.url}
            poster={poster}
            title={title}
            format={mediaPage.active.type}
            sourcePage={mediaPage.active.pageUrl || sourcePage}
            requestHeaders={mediaPage.active.requestHeaders || requestHeaders}
            extraUrls={mediaPageExtraUrls}
            resources={mediaPageResources}
            onRefreshSource={onRefreshSource}
            onPlaybackError={onPlaybackError}
            fullscreenHandleRef={innerFullscreenRef}
            suppressResourceFab={suppressResourceFab}
            overlayContainer={overlayContainer}
          />
        </MediaResourceScreen>,
        overlayContainer?.isConnected ? overlayContainer : document.body,
      )}
    </>
  )
}

function InkVideoPlayerReady({
  src,
  autoPlay = false,
  poster,
  title,
  format,
  sourcePage,
  requestHeaders,
  extraUrls,
  resources,
  onSelectResource,
  onRefreshSource,
  onPlaybackError,
  fullscreenHandleRef,
  controlRef,
  frameless = false,
  rotateStage = false,
  onFullscreenChange,
  suppressResourceFab = false,
  overlayContainer,
}: Props & {
  onSelectResource?: (resource: MediaResourceDescriptor) => void
  onFullscreenChange?: () => void
}) {
  const presentation = useVideoPresentation()
  const rootRef = useRef<HTMLDivElement>(null)
  const lifecycleGeneration = useRef(0)
  const fullscreenOperation = useRef<Promise<void> | null>(null)
  useLayoutEffect(() => {
    const generationRef = lifecycleGeneration
    generationRef.current++
    return () => { generationRef.current++ }
  }, [])
  const stageRef = useRef<HTMLDivElement>(null)
  const gestureSurfaceRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const resumeBlockedRef = useRef(false)
  const hlsRef = useRef<Hls | null>(null)
  const dashRef = useRef<{ reset: () => void } | null>(null)
  const hideTimerRef = useRef<number | null>(null)
  const scrubbingRef = useRef(false)
  const rateRef = useRef(1)
  const tapTimerRef = useRef<number | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const gestureRef = useRef<GestureState>({ ...IDLE_GESTURE })
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<PinchState | null>(null)
  const multiTouchRef = useRef(false)
  const videoViewRef = useRef<VideoViewState>(DEFAULT_VIDEO_VIEW)
  /** 当前生效的旋转模式；null 表示没有改动过 Activity 方向，退出时无需归还 */
  const rotationModeRef = useRef<RotationMode | null>(null)
  /** 始终指向最新的 toggleFullscreen，供返回键句柄在任意时刻调用 */
  const toggleFullscreenRef = useRef<() => Promise<void>>(async () => {})
  const lastTapRef = useRef(0)
  const showChromeRef = useRef(true)
  const toastTimerRef = useRef<number | null>(null)
  const hudTimerRef = useRef<number | null>(null)
  /** 音量 / 亮度手势进行中；松手后迟到的异步写入不能把淡出定时器冲掉。 */
  const levelingRef = useRef(false)
  /** Discard obsolete native level-write feedback when a gesture becomes a pinch/cancel. */
  const levelEpochRef = useRef(0)
  const levelsRef = useRef({ volume: 1, brightness: 1 })
  const levelWriteRef = useRef<{
    busy: boolean
    pending: { kind: 'volume' | 'brightness'; value: number; epoch: number } | null
  }>({ busy: false, pending: null })

  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [duration, setDuration] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [seeking, setSeeking] = useState(false)
  const [rate, setRate] = useState(1)
  const [rateMenuOpen, setRateMenuOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const seekPointer = useRef<number | null>(null)
  const [rotationMenuOpen, setRotationMenuOpen] = useState(false)
  const [resourceMenuOpen, setResourceMenuOpen] = useState(false)
  const [playerToast, setPlayerToast] = useState<string | null>(null)
  const [boosting, setBoosting] = useState(false)
  const [gestureHud, setGestureHud] = useState<GestureHud | null>(null)
  const [videoView, setVideoView] = useState<VideoViewState>(DEFAULT_VIDEO_VIEW)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 })
  const [viewInteracting, setViewInteracting] = useState(false)
  const [rotationMode, setRotationMode] = useState<RotationMode | null>(null)
  /** 无原生亮度能力时的兜底压暗层 */
  const [scrim, setScrim] = useState(0)
  const immersive = fullscreen || fallbackFullscreen
  const setSessionImmersive = presentation?.setImmersive
  const bindSessionRuntime = presentation?.bindRuntime
  const compact = presentation?.mode === 'floating' && !immersive
  const showChrome = (controlsVisible || scrubbing || rateMenuOpen || moreOpen || rotationMenuOpen || ((immersive || compact || presentation?.mode === 'page') && resourceMenuOpen)) && !boosting && !gestureHud
  const [current, setCurrent, timeline] = useTimelineValue(showChrome)
  const [buffered, setBuffered] = useTimelineValue(showChrome)
  // The floating player shares playback gestures with fullscreen; its frame owns pinching.
  const gestureEnabled = immersive || compact
  const globalVideoSurface = useHasGlobalVideoSurface()
  const runTransition = presentation?.runTransition
  const claimPlayback = useEffectEvent(() => presentation?.claimPlayback())
  const compactRef = useRef(compact)
  compactRef.current = compact
  const resourceOptions = resources?.length ? resources : []

  // Resource discovery enriches the picker/origin permissions, not the active engine.
  // Actual authentication changes reconnect while preserving the same media's position.
  const playbackContextKey = playbackHeadersKey(requestHeaders)
  const playbackContext = useMemo(() => ({
    headers: Object.fromEntries(JSON.parse(playbackContextKey) as Array<[string, string]>),
  }), [playbackContextKey])
  const extraOriginsKey = JSON.stringify(collectPlaybackOrigins({ url: src, sourcePage, extraUrls }).sort())
  const currentPlaybackOrigins = useEffectEvent(() => JSON.parse(extraOriginsKey) as string[])
  const refreshNativeOriginsRef = useRef<(() => void) | null>(null)
  const reloadCheckpointRef = useRef<PlaybackCheckpoint | null>(null)
  const [reloadRevision, setReloadRevision] = useState(0)
  const reportPlaybackError = useEffectEvent(() => onPlaybackError?.())

  const brightnessControl = useMemo(() => createBrightnessControl(setScrim), [])
  const volumeControl = useMemo(
    () => createVolumeControl(() => videoRef.current),
    [],
  )
  const levelControl = useCallback(
    (kind: 'volume' | 'brightness'): LevelControl =>
      kind === 'volume' ? volumeControl : brightnessControl,
    [brightnessControl, volumeControl],
  )

  const setScrubbingState = (value: boolean) => {
    scrubbingRef.current = value
    setScrubbing(value)
  }

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current != null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const scheduleHideControls = useCallback(() => {
    clearHideTimer()
    const video = videoRef.current
    if (!video || video.paused || scrubbing) return
    hideTimerRef.current = window.setTimeout(() => {
      // Tab can reach hidden chrome; keep it visible while keyboard users operate it.
      const root = rootRef.current
      const owner = root?.closest('[data-floating-video-window]') ?? root
      const focused = document.activeElement
      if (focused && owner?.contains(focused) && focused.matches('button,input,[role=button]')
        && (!window.CSS?.supports?.('selector(:focus-visible)') || focused.matches(':focus-visible'))) return
      setControlsVisible(false)
    }, 2600)
  }, [clearHideTimer, scrubbing])

  const revealControls = useCallback(() => {
    setControlsVisible(true)
    scheduleHideControls()
  }, [scheduleHideControls])

  const showPlayerToast = useCallback((message: string) => {
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current)
    setPlayerToast(message)
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null
      setPlayerToast(null)
    }, 1800)
    revealControls()
  }, [revealControls])

  const {
    castOpen,
    setCastOpen,
    castDevices,
    castSearching,
    castConnectingId,
    castError,
    castSession,
    castStatus,
    castSessionError,
    openCastPicker,
    refreshCastDevices,
    connectCastDevice,
    sendCastControl,
    endCast,
  } = useCastControls({
    src,
    format,
    title,
    sourcePage,
    requestHeaders,
    extraUrls,
    videoRef,
    current,
    duration,
    immersive,
    exitFullscreen: () => toggleFullscreenRef.current(),
    showPlayerToast,
  })
  const ownedOverlays = Boolean(overlayContainer?.isConnected)
  const integratedSourcePicker = Boolean((immersive || compact || presentation?.mode === 'page') && resourceOptions.length > 0 && onSelectResource)
  const hideResourceFab = suppressResourceFab || compact || presentation?.mode === 'page' || (globalVideoSurface && presentation?.mode === 'inline')
  const fullscreenFocus = useBrowserDialogFocus<HTMLDivElement>(ownedOverlays && immersive)
  const resourceFocus = useBrowserDialogFocus<HTMLDivElement>(
    ownedOverlays && resourceMenuOpen && !immersive && !hideResourceFab && resourceOptions.length > 0,
  )
  const castFocus = useBrowserDialogFocus<HTMLElement>(ownedOverlays && castOpen)
  const bindRoot = useCallback((element: HTMLDivElement | null) => {
    rootRef.current = element
    fullscreenFocus.current = element
  }, [fullscreenFocus])

  const dismissOverlay = () => {
    if (castOpen) { setCastOpen(false); return true }
    if (resourceMenuOpen) { setResourceMenuOpen(false); return true }
    if (moreOpen) { setMoreOpen(false); return true }
    if (rateMenuOpen) { setRateMenuOpen(false); return true }
    if (rotationMenuOpen) { setRotationMenuOpen(false); return true }
    return false
  }
  const dismissSessionOverlay = useEffectEvent(dismissOverlay)

  // SessionHost already owns page/fullscreen Back; floating controls should
  // intercept it only while an actual popup is open.
  useHardwareBackLayer(!immersive && presentation?.mode !== 'page'
    && (rateMenuOpen || moreOpen || (compact && resourceMenuOpen)), dismissOverlay)

  const syncBoostIndicator = useCallback((video: HTMLVideoElement) => {
    setBoosting(
      gestureRef.current.boosted && hasPlaybackRate(video, BOOST_RATE),
    )
  }, [])

  const updateVideoView = useCallback((next: VideoViewState) => {
    videoViewRef.current = next
    setVideoView(next)
  }, [])

  const localRotation = rotateStage && Capacitor.getPlatform() === 'android'
  const rotationLayer = useRef<HTMLDivElement>(null)
  const inlineBounds = useRef<DOMRect | null>(null)
  const motion = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const layer = rotationLayer.current
    if (!fallbackFullscreen || !localRotation || !layer) return
    if (layer.dataset.stageTurn) motion.current = animateStage(layer, inlineBounds.current, false)
    return () => {
      motion.current?.cancel()
      motion.current = null
    }
  }, [fallbackFullscreen, localRotation])
  // Fixed orientations rotate the video and its complete input surface together.
  // Sensor mode still delegates orientation changes to the Activity.
  const applyRotationMode = useCallback(
    async (mode: RotationMode): Promise<boolean> => {
      const generation = lifecycleGeneration.current
      rotationModeRef.current = mode
      setRotationMode(mode)
      const fixedStage = localRotation && mode !== 'sensor'
      if (fixedStage) {
        const landscape = window.innerWidth > window.innerHeight
        const rotation = mode === 'landscape' ? (landscape ? 0 : 90) : (landscape ? 270 : 0)
        updateVideoView({ ...DEFAULT_VIDEO_VIEW, rotation })
      }
      const applied = await lockVideoScreenOrientation(fixedStage ? 'current' : mode)
      if (generation !== lifecycleGeneration.current || !rootRef.current) {
        await unlockVideoScreenOrientation()
        return false
      }
      if (!fixedStage && applied && videoViewRef.current.rotation !== 0) {
        updateVideoView(DEFAULT_VIDEO_VIEW)
      }
      return fixedStage || applied
    },
    [localRotation, updateVideoView],
  )

  const releasePlayerScreenOrientation = useCallback(async () => {
    if (rotationModeRef.current == null) return
    rotationModeRef.current = null
    if (rootRef.current) setRotationMode(null)
    await unlockVideoScreenOrientation()
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      setViewport(last => last.width === width && last.height === height ? last : { width, height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const rotation = localRotation ? videoViewRef.current.rotation : 0
    updateVideoView({ ...DEFAULT_VIDEO_VIEW, rotation })
    setMediaSize({ width: 0, height: 0 })
  }, [src, localRotation, updateVideoView])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !src) return

    const url = src
    const isHls = format === 'hls' || /\.m3u8(\?|$)/i.test(url)
    const isDash = format === 'dash' || /\.mpd(\?|$)/i.test(url)
    const { headers } = playbackContext
    let cancelled = false
    const nativeSessionId = `play-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
    const preparations = new Set<Promise<boolean>>()
    const preparePlayback = (options: Parameters<typeof prepareNativeMediaPlayback>[0]) => {
      const request = prepareNativeMediaPlayback({ ...options, sessionId: nativeSessionId })
      preparations.add(request)
      void request.then(() => {
        preparations.delete(request)
        if (cancelled) void releaseNativeMediaPlayback(nativeSessionId)
      }, () => {
        preparations.delete(request)
        if (cancelled) void releaseNativeMediaPlayback(nativeSessionId)
      })
      return request
    }
    let pendingResume = reloadCheckpointRef.current ?? (autoPlay ? { position: 0, paused: false } : null)
    reloadCheckpointRef.current = null
    let intendedPlaying = pendingResume ? !pendingResume.paused : !video.paused
    let resettingSource = Boolean(pendingResume)
    let nativePrepared = false
    let registeredOriginsKey = ''
    let progressiveBridgeAttempted = false
    let progressiveProxyUrl: string | null = null
    let directRetryAttempted = false
    let progressiveRecoveryInFlight = false
    let recoveryRequestInFlight = false
    let hlsRecovery: ReturnType<typeof createHlsRecovery> | null = null
    let progressiveRecoveryTimer: ReturnType<typeof window.setTimeout> | undefined
    let bufferedStallTimer: ReturnType<typeof window.setTimeout> | undefined
    let playbackFailed = false
    let startupPhase = 'native-prepare'
    let startupTimer: ReturnType<typeof window.setTimeout> | undefined
    const clearStartup = () => {
      if (startupTimer !== undefined) window.clearTimeout(startupTimer)
      startupTimer = undefined
    }
    const clearBufferedStall = () => {
      if (bufferedStallTimer !== undefined) window.clearTimeout(bufferedStallTimer)
      bufferedStallTimer = undefined
    }
    // A video can stop advancing while readyState still reports HAVE_ENOUGH_DATA.
    // Watch actual playback progress, not only the browser's waiting event.
    // Only recover when data is already buffered ahead; slow network is not a decoder failure.
    const watchBufferedStall = () => {
      if (!isHls || bufferedStallTimer !== undefined || cancelled || playbackFailed
        || video.paused || video.ended || document.visibilityState === 'hidden') return
      const position = video.currentTime
      bufferedStallTimer = window.setTimeout(() => {
        bufferedStallTimer = undefined
        if (cancelled || playbackFailed || video.paused || video.ended || document.visibilityState === 'hidden') return
        if (video.seeking || resettingSource || pendingResume || video.currentTime > position + 0.1) {
          watchBufferedStall()
          return
        }
        let ahead = 0
        for (let i = 0; i < video.buffered.length; i++) {
          if (video.buffered.start(i) <= video.currentTime + 0.1 && video.buffered.end(i) > video.currentTime) {
            ahead = video.buffered.end(i) - video.currentTime
          }
        }
        if (ahead >= 3) {
          log.reader.warn('Buffered video decoder stalled', { readyState: video.readyState, bufferedAhead: ahead })
          hlsRecovery?.fatal('media')
        }
        watchBufferedStall()
      }, 10000)
    }
    const effectiveHeaders: Record<string, string> = { ...headers }
    if (sourcePage && !Object.keys(effectiveHeaders).some((key) => key.toLowerCase() === 'referer')) {
      try {
        if (new URL(url).origin !== new URL(sourcePage).origin) {
          effectiveHeaders.Referer = sourcePage
        }
      } catch {
        // ignore
      }
    }
    // Register newly discovered CDN origins without touching video.src or load().
    const refreshNativeOrigins = () => {
      if (cancelled || !nativePrepared || !Capacitor.isNativePlatform()) return
      const origins = currentPlaybackOrigins()
      const key = JSON.stringify(origins)
      if (key === registeredOriginsKey) return
      registeredOriginsKey = key
      void preparePlayback({
        url, sourcePage, format: isDash ? 'dash' : isHls ? 'hls' : 'progressive',
        headers: effectiveHeaders, origins, forceBridge: progressiveBridgeAttempted,
      }).catch(() => {
        if (!cancelled) {
          registeredOriginsKey = ''
          log.sniffer.warn('Unable to refresh playback origin permissions')
        }
      })
    }
    refreshNativeOriginsRef.current = refreshNativeOrigins
    // Keep long-lived playback credentials available without touching the decoder.
    // Renew the existing native lease without re-registering captured credentials.
    let renewalInFlight = false
    const renewPlaybackLease = () => {
      if (cancelled || document.hidden || !nativePrepared || renewalInFlight || !Capacitor.isNativePlatform()) return
      renewalInFlight = true
      void renewNativeMediaPlayback(nativeSessionId).then(() => {
        if (cancelled) void releaseNativeMediaPlayback(nativeSessionId)
      }).catch(() => {
        if (!cancelled) log.sniffer.warn('Unable to renew playback session lease')
      }).finally(() => { renewalInFlight = false })
    }
    const renewalTimer = window.setInterval(renewPlaybackLease, 4 * 60 * 1000)
    const onPlaybackVisibilityChange = () => {
      renewPlaybackLease()
      if (document.visibilityState === 'hidden') clearBufferedStall()
      else watchBufferedStall()
    }
    document.addEventListener('visibilitychange', onPlaybackVisibilityChange)
    const restoreCheckpoint = () => {
      if (!pendingResume || cancelled || recoveryRequestInFlight || video.readyState < 1) return
      const checkpoint = pendingResume
      if (checkpoint.position > 0) {
        const target = Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(checkpoint.position, Math.max(0, video.duration - 0.05))
          : checkpoint.position
        try {
          video.currentTime = target
          setCurrent(target)
        } catch {
          // Keep the checkpoint for loadeddata/canplay when seeking becomes valid.
          return
        }
      }
      pendingResume = null
      if (!checkpoint.paused && !resumeBlockedRef.current) {
        void video.play().catch(() => {
          if (!cancelled) setHint('点击继续播放')
        })
      }
    }
    const failPlayback = (message: string) => {
      if (cancelled) return
      playbackFailed = true
      clearStartup()
      clearBufferedStall()
      log.reader.warn('Video playback failed', { format: isHls ? 'hls' : isDash ? 'dash' : 'progressive', stage: startupPhase, readyState: video.readyState, networkState: video.networkState, mediaErrorCode: video.error?.code, message })
      hlsRecovery?.destroy()
      hlsRef.current?.stopLoad()
      setFatal(message)
      reportPlaybackError()
    }
    const armProgressiveRecovery = () => {
      progressiveRecoveryInFlight = true
      if (progressiveRecoveryTimer !== undefined) window.clearTimeout(progressiveRecoveryTimer)
      progressiveRecoveryTimer = window.setTimeout(() => {
        progressiveRecoveryInFlight = false
        progressiveRecoveryTimer = undefined
      }, 2000)
    }
    const settleProgressiveRecovery = () => {
      progressiveRecoveryInFlight = false
      if (progressiveRecoveryTimer !== undefined) {
        window.clearTimeout(progressiveRecoveryTimer)
        progressiveRecoveryTimer = undefined
      }
    }

    setReady(false)
    setFatal(null)
    setHint(null)
    setPlaying(false)
    setCurrent(pendingResume?.position ?? 0)
    if (!pendingResume) setDuration(0)
    setBuffered(0)
    setControlsVisible(true)
    setWaiting(true)
    setSeeking(false)
    setRateMenuOpen(false)
    setRotationMenuOpen(false)
    setMoreOpen(false)
    seekPointer.current = null
    scrubbingRef.current = false
    setScrubbing(false)
    startupTimer = window.setTimeout(() => {
      if (cancelled || playbackFailed) return
      failPlayback('视频加载超时，请重试或返回原站播放器')
      dashRef.current?.reset()
      video.removeAttribute('src')
      video.load()
    }, 30000)

    const markReady = () => {
      if (cancelled || playbackFailed) return
      // Metadata preload may intentionally stop here until the user presses play.
      if (video.readyState >= 3 || (video.readyState >= 1 && !intendedPlaying)) {
        clearStartup()
        startupPhase = 'ready'
      }
      // canplay can fire again after HLS buffering. Keep a held boost instead of
      // silently restoring the user's normal rate while the boost badge remains.
      video.defaultPlaybackRate = rateRef.current
      applyPlaybackRate(
        video,
        gestureRef.current.boosted ? BOOST_RATE : rateRef.current,
      )
      syncBoostIndicator(video)
      settleProgressiveRecovery()
      setWaiting(false)
      setReady(true)
      if (video.readyState >= 1) resettingSource = false
      restoreCheckpoint()
    }
    const loadProgressiveSource = () => {
      resettingSource = true
      video.src = progressiveProxyUrl || url
      video.load()
    }

    const onFatalMedia = () => {
      if (cancelled || playbackFailed || recoveryRequestInFlight || progressiveRecoveryInFlight) return
      if (
        Capacitor.isNativePlatform()
        && !isHls
        && !isDash
        && progressiveBridgeAttempted
        && !directRetryAttempted
      ) {
        directRetryAttempted = true
        recoveryRequestInFlight = true
        pendingResume ??= playbackCheckpoint(video, intendedPlaying)
        setWaiting(true)
        armProgressiveRecovery()
        void preparePlayback({
          url,
          sourcePage,
          format: 'progressive',
          headers: effectiveHeaders,
          origins: currentPlaybackOrigins(),
          forceBridge: true,
        }).then(async () => {
          if (cancelled || playbackFailed) return
          settleProgressiveRecovery()
          setFatal(null)
          progressiveProxyUrl = await nativeStreamProxyUrl(
            url,
            nativeSessionId,
          )
          if (cancelled || playbackFailed) return
          loadProgressiveSource()
        }).catch(() => {
          if (!cancelled) failPlayback('视频源暂时无法播放')
        }).finally(() => { recoveryRequestInFlight = false })
        return
      }
      if (
        Capacitor.isNativePlatform()
        && !isHls
        && !isDash
        && !progressiveBridgeAttempted
      ) {
        progressiveBridgeAttempted = true
        recoveryRequestInFlight = true
        pendingResume ??= playbackCheckpoint(video, intendedPlaying)
        setWaiting(true)
        armProgressiveRecovery()
        void preparePlayback({
          url,
          sourcePage,
          format: 'progressive',
          headers: effectiveHeaders,
          origins: currentPlaybackOrigins(),
          forceBridge: true,
        }).then(async () => {
          if (cancelled || playbackFailed) return
          settleProgressiveRecovery()
          setFatal(null)
          progressiveProxyUrl = await nativeStreamProxyUrl(
            url,
            nativeSessionId,
          )
          if (cancelled || playbackFailed) return
          loadProgressiveSource()
        }).catch(() => {
          if (!cancelled) failPlayback('视频源暂时无法播放')
        }).finally(() => { recoveryRequestInFlight = false })
        return
      }
      failPlayback('视频源暂时无法播放')
    }
    const onPlay = () => {
      // Android WebView can emit a late play when its Activity resumes, after
      // JavaScript was frozen during the background notification.
      if (resumeBlockedRef.current) { video.pause(); return }
      claimPlayback()
      if (pendingResume && !resettingSource) pendingResume.paused = false
      intendedPlaying = true
      setPlaying(true)
      setHint(null)
      watchBufferedStall()
    }
    const onPause = () => {
      clearBufferedStall()
      hlsRecovery?.interruptProgress()
      // A pause before the asynchronous source reset is user intent. A pause
      // caused by load()/an actual media error must not erase the saved intent.
      if (!resettingSource && !video.error) {
        intendedPlaying = false
        if (pendingResume) pendingResume.paused = true
      }
      setPlaying(false)
      setControlsVisible(true)
      clearHideTimer()
    }
    const onTime = () => {
      if (!scrubbingRef.current) setCurrent(pendingResume?.position ?? video.currentTime)
      if (!video.paused && !video.seeking && !resettingSource && !pendingResume) hlsRecovery?.progress(video.currentTime)
    }
    const onMeta = () => {
      if (Number.isFinite(video.duration)) setDuration(video.duration)
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setMediaSize({ width: video.videoWidth, height: video.videoHeight })
      }
      markReady()
    }
    const onDuration = () => {
      if (!pendingResume && Number.isFinite(video.duration)) setDuration(video.duration)
    }
    const onProgress = () => {
      if (!video.buffered.length) return
      try {
        setBuffered(video.buffered.end(video.buffered.length - 1))
      } catch {
        /* ignore */
      }
    }
    const onEnded = () => {
      setPlaying(false)
      setControlsVisible(true)
      clearHideTimer()
      setWaiting(false)
      setSeeking(false)
    }
    const onRateChange = () => syncBoostIndicator(video)
    // 音量手势可能解除静音，静音按钮的状态要跟着走
    const onVolumeChange = () => setMuted(video.muted)
    const onLoadStart = () => {
      setWaiting(true)
      setSeeking(false)
    }
    const onWaiting = () => { hlsRecovery?.interruptProgress(); setWaiting(true); watchBufferedStall() }
    const onSeeking = () => { clearBufferedStall(); hlsRecovery?.interruptProgress(); setSeeking(true) }
    const onSeeked = () => {
      setSeeking(false)
      setWaiting(false)
      watchBufferedStall()
    }
    const onPlaying = () => {
      clearStartup()
      startupPhase = 'playing'
      clearBufferedStall()
      resettingSource = false
      settleProgressiveRecovery()
      setWaiting(false)
      setSeeking(false)
      watchBufferedStall()
    }

    video.addEventListener('loadstart', onLoadStart)
    video.addEventListener('canplay', markReady)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('stalled', onWaiting)
    video.addEventListener('seeking', onSeeking)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('volumechange', onVolumeChange)
    video.addEventListener('loadeddata', markReady)
    video.addEventListener('loadedmetadata', onMeta)
    video.addEventListener('durationchange', onDuration)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('progress', onProgress)
    video.addEventListener('error', onFatalMedia)
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onEnded)
    video.addEventListener('ratechange', onRateChange)

    void (async () => {
      const origins = currentPlaybackOrigins()
      registeredOriginsKey = JSON.stringify(origins)
      progressiveBridgeAttempted = await preparePlayback({
        url,
        sourcePage,
        format: isDash ? 'dash' : isHls ? 'hls' : 'progressive',
        headers: effectiveHeaders,
        origins,
        forceBridge: !isHls && !isDash && needsMediaHotlinkBypass(url),
      })
      if (cancelled || playbackFailed) return
      nativePrepared = true
      refreshNativeOrigins()
      const requestContext = sourcePage || Object.keys(effectiveHeaders).length > 0
        ? { sourcePage, headers: effectiveHeaders }
        : undefined
      const bypass = needsMediaHotlinkBypass(url)
        || Boolean(isHls && sourcePage && !Capacitor.isNativePlatform())
        || Boolean(isHls && progressiveBridgeAttempted && Capacitor.isNativePlatform())
      // Android 原生 MediaPlayer 的 HLS 分片请求不走 WebView 拦截，
      // 无法注入自定义 headers，必须走 hls.js + XHR 由 WebViewClient 补齐
      const useNativeHls = !Capacitor.isNativePlatform() && !bypass && Boolean(video.canPlayType('application/vnd.apple.mpegurl'))
      const HlsClass =
        isHls && !useNativeHls ? (await import('hls.js')).default : null
      if (cancelled || playbackFailed) return
      if (!isDash && !isHls && progressiveBridgeAttempted) {
        progressiveProxyUrl = await nativeStreamProxyUrl(
          url,
          nativeSessionId,
        )
        if (cancelled || playbackFailed) return
      }

      if (isDash) {
        startupPhase = 'dash-engine'
        const module = await import('dashjs')
        if (cancelled || playbackFailed) return
        const dash = module.MediaPlayer().create()
        if (Capacitor.isNativePlatform()) dash.addRequestInterceptor(async request => {
          request.headers = { ...request.headers, 'X-NewsNook-Playback-Session': nativeSessionId }
          return request
        })
        dashRef.current = dash
        startupPhase = 'dash-manifest'
        dash.initialize(video, url, false)
      } else if (isHls) {
        startupPhase = 'hls-manifest'
        if (useNativeHls) {
          video.src = url
        } else if (HlsClass?.isSupported()) {
          const hlsOrigins = new Map<string, Promise<void>>()
          for (const origin of currentPlaybackOrigins()) hlsOrigins.set(origin, Promise.resolve())
          const hls = new HlsClass(hlsPlaybackConfig({
            native: Capacitor.isNativePlatform(), sessionId: nativeSessionId, bypass, requestContext,
            prepareRequest: async requestUrl => {
              if (cancelled) throw new Error('Playback session closed')
              const origin = new URL(requestUrl).origin
              let registration = hlsOrigins.get(origin)
              if (!registration) {
                registration = preparePlayback({
                  url, sourcePage, format: 'hls', headers: effectiveHeaders,
                  origins: [...currentPlaybackOrigins(), origin],
                }).then(() => undefined).catch(error => {
                  hlsOrigins.delete(origin)
                  throw error
                })
                hlsOrigins.set(origin, registration)
              }
              await registration
              if (cancelled) throw new Error('Playback session closed')
            },
          }))
          hlsRef.current = hls
          hlsRecovery = createHlsRecovery({
            recover: kind => {
              if (cancelled) return
              if (kind === 'manifest') {
                pendingResume ??= playbackCheckpoint(video, intendedPlaying)
                resettingSource = true
                setWaiting(true)
                hls.loadSource(url)
              } else if (kind === 'network') hls.startLoad()
              else {
                pendingResume ??= playbackCheckpoint(video, intendedPlaying)
                resettingSource = true
                setWaiting(true)
                hls.recoverMediaError()
              }
            },
            fail: reason => {
              if (cancelled) return
              failPlayback(reason === 'unsupported' ? '视频流加载失败' : '视频流重试失败，请检查网络或更换视频源')
            },
          })
          hls.loadSource(url)
          hls.attachMedia(video)
          hls.on(HlsClass.Events.MANIFEST_PARSED, markReady)
          hls.on(HlsClass.Events.ERROR, (_event, data) => {
            if (!data.fatal || cancelled) return
            log.reader.warn('HLS recovery requested', { type: data.type, details: data.details, status: data.response?.code })
            const manifestFailure = data.details === HlsClass.ErrorDetails.MANIFEST_LOAD_ERROR
              || data.details === HlsClass.ErrorDetails.MANIFEST_LOAD_TIMEOUT
            hlsRecovery?.fatal(data.type === HlsClass.ErrorTypes.NETWORK_ERROR
              ? manifestFailure ? 'manifest' : 'network'
              : data.type === HlsClass.ErrorTypes.MEDIA_ERROR ? 'media' : null)
          })
        } else {
          failPlayback('当前环境不支持 HLS 播放')
        }
      } else if (bypass) {
        startupPhase = 'progressive-stream'
        if (Capacitor.isNativePlatform()) {
          // Android progressive 统一改走 localhost 代理，把 Referer/Cookie 留在原生 OkHttp 侧。
          loadProgressiveSource()
        } else {
          video.src = browserMediaProxyUrl(url)
        }
      } else {
        startupPhase = 'progressive-stream'
        loadProgressiveSource()
      }
    })().catch(() => {
      failPlayback('视频流加载失败')
    })

    return () => {
      reloadCheckpointRef.current = pendingResume ?? playbackCheckpoint(video, intendedPlaying)
      cancelled = true
      clearStartup()
      window.clearInterval(renewalTimer)
      document.removeEventListener('visibilitychange', onPlaybackVisibilityChange)
      if (!preparations.size) void releaseNativeMediaPlayback(nativeSessionId)
      if (refreshNativeOriginsRef.current === refreshNativeOrigins) refreshNativeOriginsRef.current = null
      settleProgressiveRecovery()
      hlsRecovery?.destroy()
      clearBufferedStall()
      clearHideTimer()
      video.removeEventListener('loadstart', onLoadStart)
      video.removeEventListener('canplay', markReady)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('stalled', onWaiting)
      video.removeEventListener('seeking', onSeeking)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('loadeddata', markReady)
      video.removeEventListener('loadedmetadata', onMeta)
      video.removeEventListener('durationchange', onDuration)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('progress', onProgress)
      video.removeEventListener('error', onFatalMedia)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('ratechange', onRateChange)
      video.removeEventListener('volumechange', onVolumeChange)
      hlsRef.current?.destroy()
      hlsRef.current = null
      dashRef.current?.reset()
      dashRef.current = null
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [autoPlay, clearHideTimer, format, playbackContext, reloadRevision, setBuffered, setCurrent, sourcePage, src, syncBoostIndicator])

  useEffect(() => { refreshNativeOriginsRef.current?.() }, [extraOriginsKey])

  useEffect(() => {
    const onFs = () => {
      const node = rootRef.current
      const active = Boolean(node && document.fullscreenElement === node)
      setFullscreen(active)
      if (active) setFallbackFullscreen(false)
      else {
        updateVideoView(DEFAULT_VIDEO_VIEW)
        void releasePlayerScreenOrientation()
      }
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [releasePlayerScreenOrientation, updateVideoView])

  useEffect(() => {
    const currentView = videoViewRef.current
    const pan = clampVideoPan(
      currentView.x,
      currentView.y,
      videoSurfaceForRotation(viewport, currentView.rotation),
      mediaSize,
      currentView.scale,
    )
    if (pan.x !== currentView.x || pan.y !== currentView.y) {
      updateVideoView({ ...currentView, ...pan })
    }
  }, [mediaSize, updateVideoView, viewport])

  useEffect(() => {
    if (!immersive) return
    const root = rootRef.current
    // Normal exit is already awaited by the transition. Teardown must join the
    // same queue before another session can take ownership of the Activity.
    return () => {
      if (root?.isConnected) return
      const release = async () => {
        if (Capacitor.isNativePlatform()) {
          const applied = await setVideoFullscreen(false)
          if (!applied) await setNativeFullScreen(false)
        } else {
          if (root && document.fullscreenElement === root) {
            try {
              await document.exitFullscreen()
            } catch {
              // Keep current browser fullscreen state if exit is rejected.
            }
          }
          await setNativeFullScreen(false)
        }
        await releasePlayerScreenOrientation()
        recoverAppScrollSurfaces()
      }
      void (runTransition ? runTransition(release) : release())
    }
  }, [immersive, releasePlayerScreenOrientation, runTransition])

  useEffect(() => {
    if (immersive) return
    recoverAppScrollSurfaces()
  }, [immersive])

  /** 进入全屏时对齐当前系统档位，退出时把亮度还给系统。 */
  useEffect(() => {
    if (!gestureEnabled) {
      brightnessControl.release()
      volumeControl.release()
      return
    }

    let cancelled = false
    void (async () => {
      const [volume, brightness] = await Promise.all([
        volumeControl.read(),
        brightnessControl.read(),
      ])
      if (cancelled) return
      levelsRef.current = { volume, brightness }
    })()

    return () => {
      cancelled = true
    }
  }, [brightnessControl, gestureEnabled, volumeControl])

  useEffect(() => {
    if (playing && !scrubbing) scheduleHideControls()
    else {
      clearHideTimer()
      setControlsVisible(true)
    }
  }, [playing, scrubbing, scheduleHideControls, clearHideTimer])

  useEffect(
    () => () => {
      if (tapTimerRef.current != null) window.clearTimeout(tapTimerRef.current)
      if (longPressTimerRef.current != null) window.clearTimeout(longPressTimerRef.current)
      if (hudTimerRef.current != null) window.clearTimeout(hudTimerRef.current)
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current)
      const surface = gestureSurfaceRef.current
      if (surface) {
        activePointersRef.current.forEach((_, pointerId) => {
          if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId)
        })
      }
      activePointersRef.current.clear()
      pinchRef.current = null
      // 卸载时若仍在全屏，窗口亮度必须归还系统，否则整个应用会一直停在调暗状态
      brightnessControl.release()
      volumeControl.release()
      if (!runTransition) void releasePlayerScreenOrientation()
      recoverAppScrollSurfaces()
    },
    [brightnessControl, releasePlayerScreenOrientation, runTransition, volumeControl],
  )

  const playWithFallback = async () => {
    const video = videoRef.current
    if (!video) return
    resumeBlockedRef.current = false

    setHint(null)
    try {
      await video.play()
      revealControls()
      return
    } catch {
      /* 部分 WebView 要求先静音 */
    }

    try {
      const wasMuted = video.muted
      video.muted = true
      setMuted(true)
      await video.play()
      if (!wasMuted) {
        video.muted = false
        setMuted(false)
      }
      revealControls()
    } catch {
      setHint('播放被系统拦截，请再点一次')
    }
  }

  const togglePlay = async () => {
    const video = videoRef.current
    if (!video || fatal) return
    if (!video.paused) {
      video.pause()
      return
    }
    await playWithFallback()
  }



  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
    showPlayerToast(video.muted ? '已静音' : '已取消静音')
  }

  const cancelSeek = () => {
    if (seekPointer.current == null) return
    seekPointer.current = null
    setScrubbingState(false)
    setCurrent(videoRef.current?.currentTime ?? 0)
    revealControls()
  }

  const onSeekInput = (value: number) => {
    // Keyboard and assistive changes need no pointer-up transaction.
    if (seekPointer.current == null) { onSeekCommit(value); return }
    if (!duration) return
    setScrubbingState(true)
    setCurrent(value)
  }

  const onSeekCommit = (value: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = value
    setCurrent(value)
    setScrubbingState(false)
    revealControls()
  }

  const enterPlayerFullscreen = async (root: HTMLDivElement) => {
    const generation = lifecycleGeneration.current
    const current = () => generation === lifecycleGeneration.current && rootRef.current === root
    // Capacitor owns the Android window. Hide bars before the fixed player is
    // promoted to fullscreen so there is no frame where transparent system-bar
    // icons can sit on top of the video. DOM Fullscreen remains web-only.
    if (Capacitor.isNativePlatform()) {
      if (localRotation) inlineBounds.current = stageRef.current?.getBoundingClientRect() ?? null
      const applied = await setVideoFullscreen(true)
      if (!applied) await setNativeFullScreen(true)
      if (!current()) {
        const restored = await setVideoFullscreen(false)
        if (!restored) await setNativeFullScreen(false)
        return false
      }
      setFallbackFullscreen(true)
      return true
    }

    try {
      await root.requestFullscreen()
      if (!current()) {
        if (document.fullscreenElement === root) await document.exitFullscreen()
        return false
      }
    } catch {
      if (!current()) return false
      setFallbackFullscreen(true)
    }
    return true
  }

  const performFullscreenToggle = async () => {
    const root = rootRef.current
    if (!root) return
    const generation = lifecycleGeneration.current
    const current = () => generation === lifecycleGeneration.current && rootRef.current === root
    const exiting = fallbackFullscreen || document.fullscreenElement === root
    if (fallbackFullscreen) {
      if (localRotation && rotationLayer.current && videoView.rotation) {
        motion.current?.cancel()
        motion.current = animateStage(rotationLayer.current, inlineBounds.current, true)
        if (motion.current) await waitForStage(motion.current)
        if (!current()) return
      }
      if (Capacitor.isNativePlatform()) {
        const applied = await setVideoFullscreen(false)
        if (!applied) await setNativeFullScreen(false)
      }
      if (!current()) return
      setFallbackFullscreen(false)
      updateVideoView(DEFAULT_VIDEO_VIEW)
    } else if (document.fullscreenElement === root) {
      try {
        await document.exitFullscreen()
      } catch {
        // Keep the current browser fullscreen state if the platform rejects exit.
      }
    } else {
      if (!await enterPlayerFullscreen(root)) return
    }

    if (!current()) return

    setRateMenuOpen(false)
    setRotationMenuOpen(false)
    setResourceMenuOpen(false)
    if (exiting) {
      await releasePlayerScreenOrientation()
      updateVideoView(DEFAULT_VIDEO_VIEW)
    } else {
      // 默认：横屏视频锁横屏，竖屏视频跟随设备（见 defaultRotationMode）
      const mode = defaultRotationMode(mediaSize.width, mediaSize.height)
      if (mode) {
        // MainActivity already reasserts immersive bars after configuration
        // changes. Re-entering here costs another bridge round trip and resets
        // its retry window, even if the physical orientation never changed.
        await applyRotationMode(mode)
        if (!current()) return
      }
    }
    revealControls()
  }

  const runFullscreenOperation = (operation: () => Promise<void>): Promise<void> => {
    if (fullscreenOperation.current) return fullscreenOperation.current
    const task = Capacitor.isNativePlatform() && runTransition
      ? runTransition(operation) : operation()
    fullscreenOperation.current = task
    void task.then(() => {
      if (fullscreenOperation.current === task) fullscreenOperation.current = null
    }, () => { if (fullscreenOperation.current === task) fullscreenOperation.current = null })
    return task
  }
  const toggleFullscreen = () => runFullscreenOperation(performFullscreenToggle)

  const enterFullscreenWithOrientation = (orientation?: 'portrait' | 'landscape') =>
    runFullscreenOperation(async () => {
      const root = rootRef.current
      if (!root) return
      const generation = lifecycleGeneration.current
      const current = () => generation === lifecycleGeneration.current && rootRef.current === root
      const alreadyFullscreen = fallbackFullscreen || document.fullscreenElement === root
      if (!alreadyFullscreen) {
        if (!await enterPlayerFullscreen(root)) return
        if (!current()) return
      }
      setRateMenuOpen(false)
      setRotationMenuOpen(false)
      setResourceMenuOpen(false)
      const mode = orientation ?? defaultRotationMode(mediaSize.width, mediaSize.height)
      if (mode) {
        await applyRotationMode(mode)
        if (!current()) return
      }
      revealControls()
    })

  const controlHandleStateRef = useRef<InkVideoPlayerControlHandle>({
    enterFullscreen: async () => undefined,
    openCast: () => undefined,
  })
  controlHandleStateRef.current.enterFullscreen = enterFullscreenWithOrientation
  controlHandleStateRef.current.openCast = () => {
    openCastPicker()
    revealControls()
  }
  useLayoutEffect(() => {
    const targetRef = controlRef
    if (!targetRef) return
    const handle: InkVideoPlayerControlHandle = {
      enterFullscreen: (orientation) => controlHandleStateRef.current.enterFullscreen(orientation),
      openCast: () => controlHandleStateRef.current.openCast(),
    }
    targetRef.current = handle
    return () => {
      if (targetRef.current === handle) targetRef.current = null
    }
  }, [controlRef])

  toggleFullscreenRef.current = toggleFullscreen

  // Move the stable host before paint, while the new stage geometry is applied.
  useLayoutEffect(() => {
    setSessionImmersive?.(immersive)
  }, [immersive, setSessionImmersive])

  useEffect(() => bindSessionRuntime?.({
    pause: () => { resumeBlockedRef.current = true; videoRef.current?.pause() },
    dismissOverlay: () => dismissSessionOverlay(),
    exitFullscreen: async () => {
      if (fullscreenOperation.current) await fullscreenOperation.current
      if (rootRef.current?.dataset.videoFullscreen === 'true') await toggleFullscreenRef.current()
    },
  }), [bindSessionRuntime])

  const floatPlayer = async () => {
    const generation = lifecycleGeneration.current
    if (immersive) await toggleFullscreen()
    if (generation !== lifecycleGeneration.current || !rootRef.current) return
    setRateMenuOpen(false)
    setResourceMenuOpen(false)
    updateVideoView(DEFAULT_VIDEO_VIEW)
    presentation?.float()
  }

  const applyRate = (next: number) => {
    rateRef.current = next
    setRate(next)
    const video = videoRef.current
    if (video) {
      video.defaultPlaybackRate = next
      if (!applyPlaybackRate(video, next)) {
        setHint('当前视频暂不支持此播放速度')
      }
    }
    setRateMenuOpen(false)
    revealControls()
  }

  const startBoost = () => {
    const video = videoRef.current
    if (!video || video.paused || fatal) return
    gestureRef.current.boosted = true
    if (!applyPlaybackRate(video, BOOST_RATE)) {
      gestureRef.current.boosted = false
      setBoosting(false)
      setHint(`当前视频暂不支持 ${BOOST_RATE}x 播放`)
      revealControls()
      return
    }
    setHint(null)
    syncBoostIndicator(video)
    setControlsVisible(false)
    clearHideTimer()
  }

  const endBoost = () => {
    if (!gestureRef.current.boosted) return
    gestureRef.current.boosted = false
    const video = videoRef.current
    if (video) applyPlaybackRate(video, rateRef.current)
    setBoosting(false)
    revealControls()
  }

  const clearGestureTimers = () => {
    if (longPressTimerRef.current != null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  const showHud = (hud: GestureHud) => {
    if (hudTimerRef.current != null) {
      window.clearTimeout(hudTimerRef.current)
      hudTimerRef.current = null
    }
    setGestureHud(hud)
  }

  const fadeHud = () => {
    if (hudTimerRef.current != null) window.clearTimeout(hudTimerRef.current)
    hudTimerRef.current = window.setTimeout(() => {
      hudTimerRef.current = null
      setGestureHud(null)
    }, HUD_LINGER_MS)
  }

  const showViewHud = (view: VideoViewState) => {
    showHud({ kind: 'zoom', scale: view.scale, rotation: view.rotation })
  }



  const chooseRotationMode = (mode: RotationMode) => runFullscreenOperation(async () => {
    if (!immersive || !rootRef.current) return
    const applied = await applyRotationMode(mode)
    if (!rootRef.current) return
    if (!applied) {
      const landscape = viewport.width > viewport.height
      const rotation = mode === 'sensor' ? 0 : mode === 'landscape' ? (landscape ? 0 : 90) : (landscape ? 90 : 0)
      updateVideoView({ ...DEFAULT_VIDEO_VIEW, rotation: normalizeVideoRotation(rotation) })
    }
    showHud({ kind: 'mode', label: ROTATION_MODE_LABEL[mode] })
    fadeHud()
    revealControls()
  })

  const rotateVideoView = () => runFullscreenOperation(async () => {
    const root = rootRef.current
    if (!root) return
    const generation = lifecycleGeneration.current
    const current = () => generation === lifecycleGeneration.current && rootRef.current === root
    if (!immersive) {
      // 内嵌态点旋转：先进全屏并套用默认旋转模式，不额外循环
      if (!await enterPlayerFullscreen(root) || !current()) return
      const mode = defaultRotationMode(mediaSize.width, mediaSize.height)
      if (mode) await applyRotationMode(mode)
      if (!current()) return
      revealControls()
      return
    }

    // 全屏内循环切换旋转模式：锁横 → 跟随设备 → 锁竖
    const nextMode = nextRotationMode(rotationModeRef.current)
    const applied = await applyRotationMode(nextMode)
    if (!current()) return
    showHud({ kind: 'mode', label: ROTATION_MODE_LABEL[nextMode] })
    fadeHud()
    if (!applied && nextMode !== 'sensor') {
      // 浏览器没有方向锁定能力：沿用 CSS 旋转兜底
      const currentView = videoViewRef.current
      const rotation = normalizeVideoRotation(currentView.rotation + 90)
      const pan = clampVideoPan(
        currentView.x,
        currentView.y,
        videoSurfaceForRotation(viewport, rotation),
        mediaSize,
        currentView.scale,
      )
      const next = { ...currentView, ...pan, rotation }
      updateVideoView(next)
      showViewHud(next)
      fadeHud()
    }
    revealControls()
  })

  // 宿主页面读取该句柄：返回键在全屏时先退出全屏，而不是关闭文章
  useEffect(() => {
    if (!fullscreenHandleRef) return
    const handle: InkVideoPlayerFullscreenHandle = {
      immersive,
      exit: () => {
        if (immersive) toggleFullscreenRef.current()
      },
    }
    fullscreenHandleRef.current = handle
    onFullscreenChange?.()
    return () => {
      if (fullscreenHandleRef.current === handle) fullscreenHandleRef.current = null
      onFullscreenChange?.()
    }
  }, [fullscreenHandleRef, immersive, onFullscreenChange])

  const pointerPair = () => {
    const pointers = Array.from(activePointersRef.current.values())
    if (pointers.length < 2) return null
    const [first, second] = pointers
    return {
      distance: Math.hypot(second.x - first.x, second.y - first.y),
      midpoint: {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
      },
    }
  }

  const pointerLocation = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const physicalSurface = { width: rect.width, height: rect.height }
    const point = videoPointForRotation(
      event.clientX - rect.left,
      event.clientY - rect.top,
      physicalSurface,
      videoViewRef.current.rotation,
    )
    return {
      point,
      surface: videoSurfaceForRotation(physicalSurface, videoViewRef.current.rotation),
    }
  }

  /**
   * 档位写入是异步的（原生桥或元素音量），滑动过程中只保留最后一个目标值，
   * 避免每个 pointermove 都排队一次调用。
   */
  const invalidateLevelWrites = () => {
    levelEpochRef.current++
    levelWriteRef.current.pending = null
    levelingRef.current = false
  }

  const commitLevel = (kind: 'volume' | 'brightness', value: number) => {
    const queue = levelWriteRef.current
    queue.pending = { kind, value, epoch: levelEpochRef.current }
    if (queue.busy) return
    queue.busy = true
    void (async () => {
      while (queue.pending != null) {
        const next = queue.pending
        queue.pending = null
        if (next.epoch !== levelEpochRef.current) continue
        const applied = await levelControl(next.kind).write(next.value)
        // Android writes may resolve after a second finger starts a pinch.
        // Old values must never replace a zoom HUD or cancel its fade timer.
        if (next.epoch === levelEpochRef.current) {
          showHud({ kind: next.kind, value: applied })
        }
      }
      queue.busy = false
      // A stale native write must not dismiss an active pinch's zoom HUD.
      if (!levelingRef.current && activePointersRef.current.size === 0) fadeHud()
    })()
  }

  /** Fullscreen and floating video share the same direction-locked playback gestures. */
  const lockGesture = (gesture: GestureState, dx: number, dy: number) => {
    const axis = resolveGesture(dx, dy, gesture.localX, gesture.surface)
    // Vertical level gestures must work from the FIRST downward stroke anywhere
    // on the fullscreen video. Only seeking stays restricted to the thumb zone.
    if (axis === 'none' || (axis === 'seek' && !gesture.thumb)) return
    gesture.axis = axis
    levelingRef.current = axis === 'volume' || axis === 'brightness'
    const video = videoRef.current
    gesture.fromTime = video ? video.currentTime : 0
    gesture.fromLevel =
      axis === 'volume'
        ? levelsRef.current.volume
        : axis === 'brightness'
          ? levelsRef.current.brightness
          : 0
    setControlsVisible(false)
    clearHideTimer()
    setRateMenuOpen(false)
  }

  const trackGesture = (gesture: GestureState, dx: number, dy: number) => {
    if (gesture.axis === 'seek') {
      const video = videoRef.current
      const total = video && Number.isFinite(video.duration) ? video.duration : 0
      const width = compact ? Math.max(gesture.surface.width, 360) : gesture.surface.width
      const offset = seekOffsetSeconds(dx, width, total)
      showHud({
        kind: 'seek',
        target: clampSeekTarget(gesture.fromTime, offset, total),
        offset,
      })
      return
    }

    const kind = gesture.axis === 'volume' ? 'volume' : 'brightness'
    // A compact 130px-high view needs a larger reference height for fine control.
    const height = compact ? Math.max(gesture.surface.height, 280) : gesture.surface.height
    const next = clampLevel(gesture.fromLevel + levelOffset(dy, height))
    levelsRef.current[kind] = next
    commitLevel(kind, next)
  }

  /** 松手才真正跳转，滑动过程中只做预览，避免 HLS 反复起播。 */
  const finishGesture = (gesture: GestureState, dx: number) => {
    if (gesture.axis === 'seek') {
      const video = videoRef.current
      const total = video && Number.isFinite(video.duration) ? video.duration : 0
      if (video && total > 0) {
        const width = compact ? Math.max(gesture.surface.width, 360) : gesture.surface.width
        const offset = seekOffsetSeconds(dx, width, total)
        const target = clampSeekTarget(gesture.fromTime, offset, total)
        video.currentTime = target
        setCurrent(target)
      }
    }
    levelingRef.current = false
    fadeHud()
  }

  /**
   * 触摸落下时再对齐一次真实档位：音量可能刚被物理按键改过。
   * 读取是异步的，手势一旦锁定方向就以自己的连续值为准，不再回填。
   */
  const syncLevels = (gesture: GestureState) => {
    void (async () => {
      const [volume, brightness] = await Promise.all([
        volumeControl.read(),
        brightnessControl.read(),
      ])
      if (multiTouchRef.current || gestureRef.current !== gesture || gesture.axis !== 'none') return
      levelsRef.current = { volume, brightness }
    })()
  }

  const onGesturePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (fatal) return
    // WebView may retarget pointerup to the floating frame after a pinch.
    // A pointer without capture is no longer owned by this player, even when
    // the browser omitted the matching up/cancel event on the child surface.
    let discarded = false
    for (const id of activePointersRef.current.keys()) {
      if (!event.currentTarget.hasPointerCapture(id)) {
        activePointersRef.current.delete(id)
        discarded = true
      }
    }
    if (discarded && activePointersRef.current.size === 0) {
      endBoost()
      pinchRef.current = null
      multiTouchRef.current = false
      setViewInteracting(false)
      clearGestureTimers()
      invalidateLevelWrites()
      gestureRef.current = { ...IDLE_GESTURE }
      fadeHud()
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const { point, surface } = pointerLocation(event)
    activePointersRef.current.set(event.pointerId, point)
    if (activePointersRef.current.size >= 2) {
      // FloatingVideoWindow takes ownership of both fingers to resize the frame.
      if (compactRef.current) {
        clearGestureTimers()
        endBoost()
        gestureRef.current.moved = true
        return
      }
      const pair = pointerPair()
      if (!pair) return
      multiTouchRef.current = true
      clearGestureTimers()
      endBoost()
      invalidateLevelWrites()
      gestureRef.current.moved = true
      gestureRef.current.axis = 'none'
      pinchRef.current = {
        ...pair,
        view: videoViewRef.current,
      }
      setViewInteracting(true)
      setControlsVisible(false)
      setRateMenuOpen(false)
      clearHideTimer()
      return
    }
    const gesture: GestureState = {
      ...IDLE_GESTURE,
      x: point.x,
      y: point.y,
      localX: point.x,
      at: Date.now(),
      thumb: compact || (immersive && isThumbZone(point.y, surface.height)),
      surface,
      fromView: videoViewRef.current,
    }
    gestureRef.current = gesture
    clearGestureTimers()
    // Zoom is a viewing transform, not a reason to disable long-press boost.
    // Starting a pinch or moving past touch slop cancels this timer below.
    const pointerId = event.pointerId
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null
      // Native WebView can implicitly release capture without delivering up
      // to the player. A stale timer must never start an indefinite boost.
      const surface = gestureSurfaceRef.current
      if (gestureRef.current !== gesture || gesture.moved || gesture.axis !== 'none'
        || multiTouchRef.current || activePointersRef.current.size !== 1
        || !activePointersRef.current.has(pointerId)
        || !surface?.hasPointerCapture(pointerId)) return
      startBoost()
    }, LONG_PRESS_MS)
    if (gestureEnabled) syncLevels(gesture)
  }

  const onGesturePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) return
    const { point } = pointerLocation(event)
    activePointersRef.current.set(event.pointerId, point)
    if (multiTouchRef.current) {
      const pair = pointerPair()
      const pinch = pinchRef.current
      if (!pair || !pinch) return
      const scale = pinchScale(pinch.view.scale, pinch.distance, pair.distance)
      const pan = clampVideoPan(
        pinch.view.x + pair.midpoint.x - pinch.midpoint.x,
        pinch.view.y + pair.midpoint.y - pinch.midpoint.y,
        videoSurfaceForRotation(viewport, pinch.view.rotation),
        mediaSize,
        scale,
      )
      const next = { ...pinch.view, ...pan, scale }
      updateVideoView(next)
      showViewHud(next)
      return
    }

    const gesture = gestureRef.current
    if (gesture.boosted) return

    const dx = point.x - gesture.x
    const dy = point.y - gesture.y

    if (!gesture.moved && Math.hypot(dx, dy) > TAP_SLOP_PX) {
      gesture.moved = true
      clearGestureTimers()
    }
    if (!gestureEnabled) return

    if (gesture.axis === 'none') lockGesture(gesture, dx, dy)
    if (gesture.axis === 'none') return
    trackGesture(gesture, dx, dy)
  }

  const onGesturePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) return
    const { point } = pointerLocation(event)
    // Remove first: releasePointerCapture may immediately raise lostpointercapture.
    activePointersRef.current.delete(event.pointerId)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    clearGestureTimers()
    if (multiTouchRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null
        setViewInteracting(false)
      }
      // A pinch remains a multi-touch transaction until ALL fingers lift.
      // Reclassifying the last finger as a tap loses the HUD fade and can
      // accidentally toggle controls or consume the following long-press.
      if (activePointersRef.current.size === 0) {
        multiTouchRef.current = false
        gestureRef.current = { ...IDLE_GESTURE }
        fadeHud()
        revealControls()
      }
      return
    }
    const gesture = gestureRef.current
    if (gesture.boosted) {
      endBoost()
      return
    }
    if (gesture.axis !== 'none') {
      finishGesture(gesture, point.x - gesture.x)
      gesture.axis = 'none'
      return
    }
    if (gesture.moved || fatal) return

    const now = Date.now()

    if (now - lastTapRef.current < DOUBLE_TAP_MS) {
      lastTapRef.current = 0
      if (tapTimerRef.current != null) {
        window.clearTimeout(tapTimerRef.current)
        tapTimerRef.current = null
      }
      // Fullscreen thumb zone uses double-tap play/pause; elsewhere the left
      // and right sides seek by 10 seconds, while the centre toggles playback.
      const video = videoRef.current
      const side = gesture.surface.width > 0 ? point.x / gesture.surface.width : .5
      if (video && duration > 0 && (compact || !immersive || !gesture.thumb) && (side < .36 || side > .64)) {
        const from = video.currentTime
        const target = clampSeekTarget(from, side < .36 ? -10 : 10, duration)
        onSeekCommit(target)
        showHud({ kind: 'seek', target, offset: target - from })
        fadeHud()
      } else {
        void togglePlay()
      }
      return
    }

    lastTapRef.current = now
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null
      if (rateMenuOpen) {
        setRateMenuOpen(false)
        return
      }
      if (showChromeRef.current) {
        setControlsVisible(false)
        clearHideTimer()
      } else {
        revealControls()
      }
    }, DOUBLE_TAP_MS)
  }

  const cancelGesture = () => {
    // Restore speed BEFORE resetting the owning gesture. The old order lost
    // the boosted flag, leaving both playbackRate and 2.5x UI stuck.
    endBoost()
    const surface = gestureSurfaceRef.current
    const capturedIds = Array.from(activePointersRef.current.keys())
    activePointersRef.current.clear()
    // Cancel may arrive for just one finger. Clear first to prevent recursive
    // lostpointercapture handlers while returning every captured pointer.
    for (const id of capturedIds) {
      if (surface?.hasPointerCapture(id)) surface.releasePointerCapture(id)
    }
    pinchRef.current = null
    multiTouchRef.current = false
    setViewInteracting(false)
    clearGestureTimers()
    invalidateLevelWrites()
    gestureRef.current = { ...IDLE_GESTURE }
    // Always dismiss zoom/level HUDs when the browser cancels touch.
    fadeHud()
    revealControls()
  }

  const onGesturePointerCancel = (_event: ReactPointerEvent<HTMLDivElement>) => cancelGesture()
  const cancelGestureEvent = useEffectEvent(cancelGesture)

  useEffect(() => {
    // Native Pointer Events occasionally end on the floating frame rather than
    // the captured child. Listen after React's bubble handlers so ordinary
    // pointerup commits first; only orphaned pointers remain in the registry.
    if (!gestureEnabled) {
      if (activePointersRef.current.size > 0 || gestureRef.current.boosted) cancelGestureEvent()
      return
    }
    const onTerminalPointer = (event: PointerEvent) => {
      if (activePointersRef.current.has(event.pointerId)) cancelGestureEvent()
    }
    const onLastTouchEnd = (event: TouchEvent) => {
      if (event.touches.length === 0 && activePointersRef.current.size > 0) cancelGestureEvent()
    }
    const onBlur = () => {
      if (activePointersRef.current.size > 0 || gestureRef.current.boosted) cancelGestureEvent()
    }
    const onVisibility = () => { if (document.hidden) onBlur() }
    const video = videoRef.current
    document.addEventListener('pointerup', onTerminalPointer)
    document.addEventListener('pointercancel', onTerminalPointer)
    document.addEventListener('touchend', onLastTouchEnd)
    document.addEventListener('touchcancel', onLastTouchEnd)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    video?.addEventListener('pause', onBlur)
    video?.addEventListener('ended', onBlur)
    return () => {
      document.removeEventListener('pointerup', onTerminalPointer)
      document.removeEventListener('pointercancel', onTerminalPointer)
      document.removeEventListener('touchend', onLastTouchEnd)
      document.removeEventListener('touchcancel', onLastTouchEnd)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      video?.removeEventListener('pause', onBlur)
      video?.removeEventListener('ended', onBlur)
    }
  }, [gestureEnabled])

  const openSpeed = () => {
    setMoreOpen(false)
    setRotationMenuOpen(false)
    setResourceMenuOpen(false)
    setRateMenuOpen(true)
    revealControls()
  }
  const jump = (delta: number) => {
    const from = videoRef.current?.currentTime ?? current
    setMoreOpen(false)
    onSeekCommit(clampSeekTarget(from, delta, duration))
  }
  const openOrientation = () => {
    setMoreOpen(false)
    if (!immersive) { void rotateVideoView(); return }
    setRotationMenuOpen(true)
    setRateMenuOpen(false)
    setResourceMenuOpen(false)
    revealControls()
  }
  const progress = duration > 0 ? current / duration : 0
  const bufferRatio = duration > 0 ? Math.min(1, buffered / duration) : 0
  const surface = videoSurfaceForRotation(viewport, videoView.rotation)
  const narrow = compact || (surface.width > 0 && surface.width < 324)
  const short = surface.height > 0 && surface.height < 200
  const frameChrome = moreOpen || rateMenuOpen || resourceMenuOpen ? 'panel'
    : !ready || fatal || showChrome ? 'shown' : 'hidden'
  useLayoutEffect(() => {
    if (!presentation || !compact) return
    presentation.setWindowChrome(frameChrome)
  }, [compact, frameChrome, presentation])
  useLayoutEffect(() => {
    if (!presentation || !compact) return
    const ref = presentation.revealWindowChrome
    ref.current = revealControls
    return () => { ref.current = null }
  }, [compact, presentation, revealControls])
  const condensed = compact || surface.width < 470
  const showStatus = immersive && !condensed && showChrome
  const statusMessage = getVideoStatusMessage({
    ready,
    fatal,
    scrubbing,
    waiting,
    seeking,
  })
  // Percentage sizing follows the stage in the very first frame of an
  // orientation/host change. Only the CSS quarter-turn fallback swaps axes.
  const swapAxes = videoView.rotation % 180 !== 0

  showChromeRef.current = showChrome

  return (
    <>
      <div
      ref={bindRoot}
      tabIndex={ownedOverlays && immersive ? -1 : undefined}
      role={ownedOverlays && immersive ? 'dialog' : undefined}
      aria-modal={ownedOverlays && immersive ? true : undefined}
      aria-label={ownedOverlays && immersive ? title || '视频播放' : undefined}
      onKeyDown={event => {
        if (immersive && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (moreOpen) setMoreOpen(false)
          else if (rotationMenuOpen) setRotationMenuOpen(false)
          else if (rateMenuOpen) setRateMenuOpen(false)
          else if (resourceMenuOpen) setResourceMenuOpen(false)
          else if (castOpen) setCastOpen(false)
          else void toggleFullscreenRef.current()
        }
      }}
      // 播放器控件叠在画面上，始终按深色配色渲染
      data-theme="dark"
      // 播放器内的横滑属于播放手势，阅读页的滑动返回不应再接管
      data-video-gestures=""
      data-no-font-pinch=""
      data-video-fullscreen={immersive ? 'true' : undefined}
      data-video-compact={compact ? 'true' : undefined}
      data-video-scrubbing={scrubbing ? 'true' : undefined}
      data-video-condensed={condensed ? 'true' : undefined}
      data-video-narrow={narrow ? 'true' : undefined}
      data-video-short={short ? 'true' : undefined}
      data-video-tight={surface.width > 0 && surface.width < 238 ? 'true' : undefined}
      onFocusCapture={revealControls}
      onBlurCapture={scheduleHideControls}
      data-video-sources={resourceOptions.length > 0 ? 'true' : undefined}
      data-video-page={presentation?.mode === 'page' && !immersive ? 'true' : undefined}
      style={fallbackFullscreen && presentation ? { zIndex: 130 } : undefined}
      className={`overflow-hidden bg-ink-deep ${ownedOverlays ? 'outline-none' : ''} ${
        fallbackFullscreen
          ? 'fixed inset-0 z-[100] border-0 rounded-none'
          : frameless || immersive
            ? 'border-0 rounded-none'
            : 'border border-haze rounded-2xl'
      }`}
    >
      <div
        ref={stageRef}
        data-video-stage=""
        className={`relative overflow-hidden bg-black ${immersive ? 'h-full min-h-[240px]' : 'reader-video-aspect'}`}
      >
        <div
          ref={rotationLayer}
          data-video-rotation={videoView.rotation}
          data-stage-turn={localRotation && immersive && swapAxes ? videoView.rotation : undefined}
          className="absolute left-1/2 top-1/2 overflow-hidden bg-black"
          style={{
            width: swapAxes && viewport.height > 0 ? `${viewport.height}px` : '100%',
            height: swapAxes && viewport.width > 0 ? `${viewport.width}px` : '100%',
            transform: `translate(-50%, -50%) rotate(${videoView.rotation === 270 ? -90 : videoView.rotation}deg)`,
            transition: immersive ? 'transform 180ms cubic-bezier(0.2, 0, 0, 1)' : 'none',
          }}
        >
        <video
          ref={videoRef}
          className="ink-video-player-media h-full w-full object-contain will-change-transform"
          style={{
            transform: `translate3d(${videoView.x}px, ${videoView.y}px, 0) scale(${videoView.scale})`,
            transition: viewInteracting ? 'none' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)',
          }}
          poster={poster}
          playsInline
          preload="metadata"
          controls={false}
          disablePictureInPicture
          title={title}
        />

        {ready && !fatal && (
          <div
            ref={gestureSurfaceRef}
            data-video-gesture-surface=""
            className="absolute inset-0 z-[1] touch-none select-none"
          onPointerDown={onGesturePointerDown}
          // Touch clicks already pass through pointerup's single/double-tap timer.
          // Only synthesize a toggle for keyboard activation, avoiding duplicate actions.
          onClick={compact ? event => {
            if (event.detail !== 0) return
            if (showChromeRef.current) {
              clearHideTimer()
              setControlsVisible(false)
            } else revealControls()
          } : undefined}
            onPointerMove={onGesturePointerMove}
            onPointerUp={onGesturePointerUp}
            onPointerCancel={onGesturePointerCancel}
            onLostPointerCapture={event => {
              if (activePointersRef.current.has(event.pointerId)) onGesturePointerCancel(event)
            }}
            onContextMenu={(event) => event.preventDefault()}
          />
        )}

        {scrim > 0 && (
          <div
            className="pointer-events-none absolute inset-0 z-[2] bg-black"
            style={{ opacity: scrim }}
          />
        )}

        {ready && !fatal && (
          <div
            onPointerDown={(event) => {
              event.stopPropagation()
              revealControls()
            }}
            className={`ink-video-top-chrome pointer-events-none absolute inset-x-0 top-0 z-[6] flex items-center justify-between transition-opacity duration-200 ${showChrome ? 'opacity-100' : 'opacity-0'}`}
          >
            <div className={`flex min-w-0 flex-1 items-center gap-1 overflow-hidden ${showChrome ? 'pointer-events-auto' : ''}`}>
              {immersive && (
                <button
                  type="button"
                  aria-label="退出全屏"
                  onClick={(e) => { e.stopPropagation(); void toggleFullscreen(); }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-paper/90 transition-colors active:bg-paper/15"
                >
                  <ChevronLeft size={24} strokeWidth={2} />
                </button>
              )}
              <PlayerTitle title={title || '文章视频'} />
            </div>

            <div className={`flex shrink-0 items-center gap-3 pl-2 pr-2 text-paper/90 ${showChrome ? 'pointer-events-auto' : ''}`}>
              {presentation && <button type="button" aria-label="悬浮播放" title="悬浮播放" onClick={() => void floatPlayer()} className="ink-player-top-action flex h-10 w-10 items-center justify-center rounded-full active:bg-paper/15"><PictureInPicture2 size={18} /></button>}
              {integratedSourcePicker && <button type="button" aria-label="媒体资源" title="媒体资源" aria-expanded={resourceMenuOpen} onClick={() => { setResourceMenuOpen(open => !open); setRateMenuOpen(false); setRotationMenuOpen(false) }} className="ink-player-top-action flex h-10 w-10 items-center justify-center rounded-full active:bg-paper/15"><ListVideo size={18} /></button>}
              <span className="ink-player-top-clock text-[13px] font-medium tracking-wide drop-shadow-md tabular-nums">{showStatus && <PlayerClock />}</span>
              <button
                type="button"
                className={`flex h-8 w-8 items-center justify-center rounded-full active:bg-paper/15 ${
                  castSession ? 'bg-paper/15 text-paper' : ''
                }`}
                aria-label={castSession ? `正在投屏到 ${castSession.deviceName}` : '投屏'}
                title={castSession ? `正在投屏到 ${castSession.deviceName}` : '投屏'}
                onClick={(event) => {
                  event.stopPropagation()
                  openCastPicker()
                }}
              >
                <Cast size={18} strokeWidth={2} />
              </button>
              <span className="ink-player-top-battery">{showStatus && <PlayerBattery />}</span>
            </div>
          </div>
        )}

        {ready && !fatal && !waiting && showChrome && (compact || (!playing && (!short || surface.height >= 158))) && (
          <button
            type="button"
            aria-label={playing ? '暂停' : '播放'}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              void togglePlay()
            }}
            className={`ink-video-abs-center ${compact ? 'ink-video-mini-toggle' : ''} z-[5] flex h-14 w-14 items-center justify-center rounded-full text-paper`}
          >
            {playing
              ? <Pause size={23} strokeWidth={1.7} fill="currentColor" fillOpacity={0.12} />
              : <Play size={25} strokeWidth={1.6} className="ml-1" fill="currentColor" fillOpacity={0.16} />}
          </button>
        )}
        {ready && !fatal && (rateMenuOpen || moreOpen || rotationMenuOpen) && (
          <PlayerActionPanel
            title={rateMenuOpen ? '播放速度' : rotationMenuOpen ? '屏幕方向' : '更多操作'}
            onClose={() => {
              setRateMenuOpen(false)
              setMoreOpen(false)
              setRotationMenuOpen(false)
              revealControls()
            }}>
            {rateMenuOpen ? (
              <div className="ink-player-rate-menu" role="group" aria-label="播放速度">
                {PLAYBACK_RATES.map(value => (
                  <button key={value} type="button" onClick={() => applyRate(value)}
                    aria-pressed={value === rate}>{value}×</button>
                ))}
              </div>
            ) : rotationMenuOpen ? (
              <PlayerRotationMenu value={rotationMode} onSelect={mode => void chooseRotationMode(mode)} onClose={() => setRotationMenuOpen(false)} />
            ) : (
              <div className="ink-player-more">
                {compact && <button type="button" onClick={openSpeed} aria-label="播放速度">{rate}× 倍速</button>}
                {duration > 0 && <>
                  <button type="button" onClick={() => jump(-15)} aria-label="后退 15 秒">后退 15s</button>
                  <button type="button" onClick={() => jump(15)} aria-label="前进 15 秒">前进 15s</button>
                </>}
                <button type="button" aria-label={immersive ? '屏幕方向' : '切换横竖屏'} onClick={openOrientation}>
                  {immersive ? '屏幕方向' : '横竖屏'}
                </button>
                {compact && <>
                  <button type="button" onClick={() => { setMoreOpen(false); openCastPicker() }}>{castSession ? '投屏遥控' : '投屏'}</button>
                  {integratedSourcePicker && <button type="button" onClick={() => { setMoreOpen(false); setResourceMenuOpen(true) }}>媒体资源</button>}
                </>}
              </div>
            )}
          </PlayerActionPanel>
        )}
        {compact && ready && !fatal && duration > 0 && !showChrome && (
          <MiniProgress sample={timeline} duration={duration} />
        )}

        {gestureHud && <GestureHudOverlay hud={gestureHud} duration={duration} />}
        {integratedSourcePicker && resourceMenuOpen && onSelectResource && <PlayerSourceSheet
          resources={resourceOptions}
          fallbackTitle={title}
          activeUrl={src}
          activeFormat={playableFormatForUrl(src, format)}
          onClose={() => setResourceMenuOpen(false)}
          onSelect={onSelectResource}
        />}

        {boosting && (
          <div
            className="pointer-events-none absolute inset-x-0 z-[2] flex justify-center"
            style={{ top: 'calc(var(--sat, 0px) + 12px)' }}
          >
            <span className="inline-block whitespace-nowrap rounded-full bg-ink-raised/85 px-3 py-1 text-[11px] leading-none text-paper">
              {BOOST_RATE}x 快进中
            </span>
          </div>
        )}

        {playerToast && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[76px] z-[9] flex justify-center px-4">
            <div
              role="status"
              aria-live="polite"
              className="rounded-full bg-black/85 px-4 py-2 text-[12px] font-medium text-paper shadow-xl"
            >
              {playerToast}
            </div>
          </div>
        )}

        {statusMessage && !scrubbing && (
          <div className="ink-video-status-notice pointer-events-none absolute inset-0 z-[2] flex items-center justify-center">
            <div className="flex items-center gap-2 rounded-full bg-ink-raised/80 px-3 py-2 text-[12px] text-paper">
              <LoaderCircle className="h-4 w-4 animate-spin text-paper/80" strokeWidth={1.8} />
              <span>{statusMessage}</span>
            </div>
          </div>
        )}

        {fatal && (
          <div className="ink-player-error absolute inset-0 z-[4] flex flex-col items-center gap-2 bg-black/70 px-4 text-center">
            <AlertCircle className="h-6 w-6 text-cinnabar-fg" strokeWidth={1.6} />
            <div className="text-[13px] text-paper">{fatal}</div>
            <button
              type="button"
              aria-label="重试当前视频"
              className="rounded-full border border-paper/30 px-3 py-1.5 text-[12px] text-paper"
              onClick={(event) => {
                event.stopPropagation()
                setReloadRevision(value => value + 1)
              }}
            >
              重试播放
            </button>
            {presentation?.detached && <div className="text-[11px] text-paper/65">地址可能已失效，请返回来源页重新探测</div>}
            {onRefreshSource && (
              <button
                type="button"
                className="rounded-full border border-paper/30 px-3 py-1.5 text-[12px] text-paper"
                onClick={(event) => {
                  event.stopPropagation()
                  onRefreshSource()
                }}
              >
                重新探测
              </button>
            )}
          </div>
        )}

        {immersive && (!ready || fatal) && (
          <button type="button" className="ink-player-exit" aria-label="退出全屏" onClick={() => void toggleFullscreen()}><ChevronLeft size={22} /></button>
        )}
        {presentation && !compact && (!ready || fatal) && <button type="button" aria-label="悬浮播放" title="悬浮播放" onClick={() => void floatPlayer()} className="absolute right-2 top-2 z-[7] flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-paper"><PictureInPicture2 size={18} /></button>}

        {ready && !fatal && (
          <div
            onPointerDown={(event) => {
              event.stopPropagation()
              revealControls()
            }}
            className={`ink-video-bottom-chrome pointer-events-none absolute inset-x-0 bottom-0 z-[7] flex-col justify-end transition-opacity duration-200 ${showChrome ? 'opacity-100' : 'opacity-0'}`}
          >
            {/* Seek Bar Row */}
            <div className={`ink-player-timeline flex items-center touch-none ${showChrome ? 'pointer-events-auto' : ''}`}>
              <span className="video-time text-[11px] font-mono tracking-wide text-paper/90 shrink-0 tabular-nums">
                {formatTime(current)}
              </span>
              <div className="ink-player-track-hit relative flex-1 flex items-center">
                <div className="ink-video-seek-track ink-video-y-center absolute inset-x-0 h-[3px] overflow-hidden rounded-full bg-paper/20">
                  <div
                    className="absolute inset-y-0 left-0 bg-paper/40"
                    style={{ width: `${bufferRatio * 100}%` }}
                  />
                  <div
                    className="ink-video-seek-played absolute inset-y-0 left-0 bg-cinnabar"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.05}
                  value={Number.isFinite(current) ? current : 0}
                  disabled={!duration}
                  aria-label="播放进度"
                  aria-valuetext={duration ? `${formatTime(current)} / ${formatTime(duration)}` : '直播'}
                  className="ink-seek absolute inset-0 w-full cursor-pointer appearance-none bg-transparent"
                  onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return
                    seekPointer.current = event.pointerId
                    setScrubbingState(true)
                  }}
                  onPointerUp={event => {
                    if (seekPointer.current !== event.pointerId) return
                    seekPointer.current = null
                    onSeekCommit(Number(event.currentTarget.value))
                  }}
                  onPointerCancel={cancelSeek}
                  onLostPointerCapture={cancelSeek}
                  onBlur={cancelSeek}
                  onChange={event => onSeekInput(Number(event.currentTarget.value))}
                />
              </div>
              <span className="video-time text-[11px] font-mono tracking-wide text-paper/90 shrink-0 tabular-nums">
                {duration > 0 ? formatTime(duration) : '直播'}
              </span>
            </div>

            {/* Keep one set of actions; CSS docks the mini-player buttons in the frame. */}
            <div className={`ink-player-control-row flex items-center justify-between ${showChrome ? 'pointer-events-auto' : ''}`}>
              {!compact && (
                <div className="ink-player-actions-main flex items-center">
                  <button type="button" aria-label={playing ? '暂停' : '播放'} onClick={() => void togglePlay()}
                    className="ink-player-primary-control">
                    {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                  </button>
                  {!narrow && duration > 0 && <>
                    <button type="button" aria-label="后退 15 秒" onClick={() => jump(-15)} className="ink-player-skip-control">
                      <RotateCcw size={21} strokeWidth={1.7} /><span aria-hidden="true">15</span>
                    </button>
                    <button type="button" aria-label="前进 15 秒" onClick={() => jump(15)} className="ink-player-skip-control">
                      <RotateCw size={21} strokeWidth={1.7} /><span aria-hidden="true">15</span>
                    </button>
                  </>}
                  <button type="button" aria-label="播放速度" aria-haspopup="dialog" aria-expanded={rateMenuOpen}
                    onClick={openSpeed} className="ink-player-rate-button">{rate}×</button>
                </div>
              )}
              <div className="ink-player-actions-extra flex items-center">
                <button type="button" className="ink-player-mute-control"
                  aria-label={muted ? '取消静音' : '静音'} aria-pressed={muted} onClick={toggleMute}>
                  {muted ? <VolumeX size={18} strokeWidth={1.9} /> : <Volume2 size={18} strokeWidth={1.9} />}
                </button>
                {narrow ? (
                  <button type="button" className="ink-player-more-control" aria-label="更多操作" aria-haspopup="dialog"
                    aria-expanded={moreOpen} onClick={() => { setMoreOpen(true); revealControls() }}>
                    <Ellipsis size={20} />
                  </button>
                ) : (
                  <button type="button" className="ink-player-rotation-control"
                    aria-label={immersive ? '屏幕方向' : '切换横竖屏'}
                    title={rotationMode ? ROTATION_MODE_LABEL[rotationMode] : '屏幕方向'}
                    aria-haspopup={immersive ? 'dialog' : undefined}
                    aria-expanded={immersive ? rotationMenuOpen : undefined} onClick={openOrientation}>
                    <RotateCw size={18} strokeWidth={1.9} />
                  </button>
                )}

                <button
                  type="button"
                  aria-label={immersive ? '退出全屏' : '全屏'}
                  onClick={() => void toggleFullscreen()}
                  className="video-fullscreen-control flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-paper/90 transition-colors active:bg-paper/15"
                >
                  {immersive ? (
                    <Minimize size={18} strokeWidth={2} />
                  ) : (
                    <Maximize size={18} strokeWidth={2} />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>

      {hint && (
        <div className="border-t border-haze px-3 py-2 text-[11px] leading-relaxed text-paper-muted">
          {hint}
        </div>
      )}
    </div>
    {typeof document !== 'undefined' && createPortal(
      <MediaResourceOverlay
        resources={resourceOptions}
        fallbackTitle={title}
        open={resourceMenuOpen && !integratedSourcePicker}
        immersive={immersive}
        suppressFab={hideResourceFab}
        dialogRef={ownedOverlays ? resourceFocus : undefined}
        layer={presentation ? 140 : undefined}
        onToggle={() => {
          setResourceMenuOpen((open) => !open)
          revealControls()
        }}
        onSelect={(resource) => {
          onSelectResource?.(resource)
          setResourceMenuOpen(false)
          revealControls()
        }}
      />,
      ownedOverlays ? overlayContainer! : document.body,
      )}
    {typeof document !== 'undefined' && createPortal(
      <CastOverlay
        open={castOpen}
        dialogRef={ownedOverlays ? castFocus : undefined}
        devices={castDevices}
        searching={castSearching}
        connectingId={castConnectingId}
        error={castError || castSessionError}
        session={castSession}
        status={castStatus}
        fallbackDuration={duration}
        onClose={() => setCastOpen(false)}
        onRefresh={() => void refreshCastDevices()}
        onConnect={(device) => void connectCastDevice(device)}
        onControl={(action, value) => void sendCastControl(action, value)}
        onStop={() => void endCast()}
      />,
      immersive && rootRef.current ? rootRef.current : ownedOverlays ? overlayContainer! : document.body,
    )}
    </>
  )
}

