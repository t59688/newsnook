import { hardwareBackLayerCount } from '../lib/hardwareBackStack'
import { useEffect, useRef, type RefObject } from 'react'

import {
  clampDragX,
  isDrawerEdgeStart,
  resolveLock,
  shouldCommit,
  VELOCITY_WINDOW_MS,
  velocityX,
  type GestureSample,
} from '../lib/edgeSwipeBack'

const SETTLE_MS = 220
const COMMIT_MIN_MS = 120
const COMMIT_MAX_MS = 280
const SETTLE_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)'
const COMMIT_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'

interface Options {
  enabled?: boolean
  edgeEnabled?: boolean
  open: boolean
  panelRef: RefObject<HTMLElement | null>
  backdropRef: RefObject<HTMLElement | null>
  onOpen: () => void
  onClose: () => void
  onDragChange: (dragging: boolean) => void
  reduced: boolean
}

interface ActiveGesture {
  id: number
  startX: number
  startY: number
  lock: 'none' | 'horizontal'
  samples: GestureSample[]
}

/**
 * 侧边栏抽屉的双向跟手手势：
 * - 关着时：屏幕上半的左缘右滑，面板与遮罩跟手拉开，阈值或甩速决定开 / 回弹；
 * - 开着时：在面板内左滑，面板与遮罩跟手收回，阈值或甩速决定收 / 回弹。
 * 拖动期间直接写合成层样式（不触发 React 重渲染），松手按阈值补间收尾；
 * 下半区让位给分类横滑（FeedScreen 的 ignoreStart 在同区域让位）。
 */
export function useDrawerSwipe({
  enabled = true,
  edgeEnabled = true,
  open,
  panelRef,
  backdropRef,
  onOpen,
  onClose,
  onDragChange,
  reduced,
}: Options): void {
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onDragChangeRef = useRef(onDragChange)
  onDragChangeRef.current = onDragChange

  useEffect(() => {
    if (!enabled || (!edgeEnabled && !open)) return
    let active: ActiveGesture | null = null
    let handedToOpen = false
    let dragX = 0
    let animTimer = 0
    let animEnd: ((event: TransitionEvent) => void) | null = null

    const width = () => panelRef.current?.clientWidth || Math.min(window.innerWidth * 0.84, 320)

    // 面板本体带背景；Tailwind v4 的 translate-x class 落在独立 translate
    // 属性上，会与内联 transform 叠加，跟手期间必须同时把 translate 归零。
    const paint = (value: number) => {
      dragX = value
      const panel = panelRef.current
      const backdrop = backdropRef.current
      const w = width()
      if (panel) {
        panel.style.transform = `translate3d(${value}px, 0, 0)`
        panel.style.translate = '0'
      }
      if (backdrop) backdrop.style.opacity = String(Math.max(0, Math.min(1, (value + w) / w)))
    }

    const clearInline = () => {
      const panel = panelRef.current
      const backdrop = backdropRef.current
      if (panel) {
        panel.style.transition = ''
        panel.style.transform = ''
        panel.style.translate = ''
      }
      if (backdrop) {
        backdrop.style.transition = ''
        backdrop.style.opacity = ''
      }
    }

    const cancelAnim = () => {
      if (animTimer) {
        window.clearTimeout(animTimer)
        animTimer = 0
      }
      if (animEnd) {
        panelRef.current?.removeEventListener('transitionend', animEnd)
        animEnd = null
      }
    }

    const animateBackdrop = (target: number, duration: number, easing: string) => {
      const backdrop = backdropRef.current
      if (!backdrop) return
      backdrop.style.transition = duration === 0 ? 'none' : `opacity ${duration}ms ${easing}`
      backdrop.style.opacity = String(target)
    }

    const animateTo = (
      target: number,
      duration: number,
      easing: string,
      complete: () => void,
    ) => {
      cancelAnim()
      const panel = panelRef.current
      if (!panel) {
        complete()
        return
      }
      const from = new DOMMatrixReadOnly(window.getComputedStyle(panel).transform).m41
      panel.style.transition = 'none'
      panel.style.transform = `translate3d(${from}px, 0, 0)`
      void panel.offsetWidth
      if (duration === 0) {
        panel.style.transform = `translate3d(${target}px, 0, 0)`
        complete()
        return
      }
      let done = false
      const finish = () => {
        if (done) return
        done = true
        cancelAnim()
        panel.style.transition = ''
        complete()
      }
      animEnd = (event) => {
        if (event.target === panel && event.propertyName === 'transform') finish()
      }
      panel.addEventListener('transitionend', animEnd)
      animTimer = window.setTimeout(finish, duration + 60)
      panel.style.transition = `transform ${duration}ms ${easing}`
      panel.style.transform = `translate3d(${target}px, 0, 0)`
    }

    const commitDuration = (remaining: number, velocity: number) =>
      reduced || remaining <= width() * 0.02
        ? 0
        : Math.round(
            Math.min(
              COMMIT_MAX_MS,
              Math.max(
                COMMIT_MIN_MS,
                Math.min(remaining / Math.max(0.9, velocity), (remaining / width()) * 320),
              ),
            ),
          )

    const addSample = (sample: GestureSample) => {
      if (!active) return
      active.samples.push(sample)
      const cutoff = sample.t - VELOCITY_WINDOW_MS
      while (active.samples.length > 2 && active.samples[1].t < cutoff) {
        active.samples.shift()
      }
    }

    const onTouchStart = (event: TouchEvent) => {
      if (active) abort()
      if (event.touches.length !== 1 || document.fullscreenElement) return
      if (!open && (hardwareBackLayerCount() > 0 || (event.target instanceof Element && event.target.closest('[role="dialog"],[aria-modal="true"]')))) return
      const touch = event.touches.item(0)
      if (!touch) return
      if (open) {
        // 收：起点必须在面板内；遮罩点击交给它自己的 onClose。
        const target = event.target
        if (!(target instanceof Node) || !panelRef.current?.contains(target)) return
      } else if (!isDrawerEdgeStart(touch.clientX, touch.clientY, window.innerHeight)) {
        return
      }
      cancelAnim()
      document.addEventListener('touchmove', onTouchMove, { passive: false })
      active = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        lock: 'none',
        samples: [{ x: touch.clientX, t: event.timeStamp }],
      }
    }

    const abort = () => {
      document.removeEventListener('touchmove', onTouchMove)
      active = null
      clearInline()
      if (!open) onDragChangeRef.current(false)
    }

    const onTouchMove = (event: TouchEvent) => {
      const current = active
      if (!current) return
      if (event.touches.length !== 1) { abort(); return }
      const touch = Array.from(event.touches).find((item) => item.identifier === current.id)
      if (!touch) {
        abort()
        return
      }
      const dx = touch.clientX - current.startX
      const dy = touch.clientY - current.startY
      if (current.lock === 'none') {
        const lock = resolveLock(dx, dy)
        if (lock === 'none') return
        // 方向不符（开手势左滑 / 收手势右滑）或纵向滚动：让位并复位。
        if (lock === 'vertical' || (open ? dx >= 0 : dx <= 0)) {
          abort()
          return
        }
        current.lock = 'horizontal'
        if (!open) onDragChangeRef.current(true)
        // 跟手期间关掉 class transition，否则每帧 paint 都被补间成橡皮筋。
        const panel = panelRef.current
        const backdrop = backdropRef.current
        if (panel) panel.style.transition = 'none'
        if (backdrop) backdrop.style.transition = 'none'
      }
      if (event.cancelable) event.preventDefault()
      const w = width()
      paint(open ? Math.max(-w, Math.min(0, dx)) : -w + clampDragX(dx, w))
      addSample({ x: touch.clientX, t: event.timeStamp })
    }

    const onTouchEnd = (event: TouchEvent) => {
      const current = active
      if (!current) return
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === current.id)
      if (!touch) { if (!event.touches.length) abort(); return }
      document.removeEventListener('touchmove', onTouchMove)
      if (current.lock !== 'horizontal') {
        active = null
        clearInline()
        if (!open) onDragChangeRef.current(false)
        return
      }
      addSample({ x: touch.clientX, t: event.timeStamp })
      const velocity = velocityX(current.samples)
      const w = width()
      active = null

      if (open) {
        // 收：左移距离或左甩速度过阈即收回；否则回弹到开位。
        const commit = shouldCommit(-dragX, -velocity, w)
        if (reduced) {
          clearInline()
          if (commit) onCloseRef.current()
          return
        }
        const target = commit ? -w : 0
        const duration = commit ? commitDuration(Math.abs(w + dragX), velocity) : SETTLE_MS
        const easing = commit ? COMMIT_EASING : SETTLE_EASING
        animateBackdrop(commit ? 0 : 1, duration, easing)
        animateTo(target, duration, easing, () => {
          if (commit) {
            // 保留内联关位直到门户卸载：此刻清内联会按开帧 class 跳位。
            onCloseRef.current()
          } else {
            clearInline()
          }
        })
        return
      }

      // 开：右移距离或甩速过阈即拉开；否则回弹到关位。
      const offset = dragX + w
      if (reduced) {
        clearInline()
        if (shouldCommit(offset, velocity, w)) {
          handedToOpen = true
          onOpenRef.current()
        }
        onDragChangeRef.current(false)
        return
      }
      if (shouldCommit(offset, velocity, w)) {
        animateTo(0, commitDuration(w - offset, velocity), COMMIT_EASING, () => {
          // 内联样式由 NavDrawer 在 open 生效后的 effect 清除，避免中间帧跳回关位。
          handedToOpen = true
          onOpenRef.current()
          onDragChangeRef.current(false)
        })
      } else {
        animateTo(-w, SETTLE_MS, SETTLE_EASING, () => {
          clearInline()
          onDragChangeRef.current(false)
        })
      }
    }

    const onTouchCancel = () => { cancelAnim(); abort() }
    const onVisibility = () => { if (document.hidden) onTouchCancel() }
    window.addEventListener('blur', onTouchCancel)
    window.addEventListener('pagehide', onTouchCancel)
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd)
    window.addEventListener('touchcancel', onTouchCancel)
    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchCancel)
      window.removeEventListener('blur', onTouchCancel)
      window.removeEventListener('pagehide', onTouchCancel)
      document.removeEventListener('visibilitychange', onVisibility)
      cancelAnim()
      // 仅在拖拽仍活跃时复位；提交后的补间收尾由各自回调负责，
      // 无条件清理会让 commit-open 的中间帧按关帧 class 跳位。
      if (!handedToOpen && (active || !open)) abort()
    }
  }, [enabled, edgeEnabled, open, panelRef, backdropRef, reduced])
}