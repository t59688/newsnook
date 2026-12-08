import { useEffect, useRef, type RefObject } from 'react'

import {
  clampDragX,
  isDrawerEdgeStart,
  resolveLock,
  shouldCommit,
  velocityX,
  type GestureSample,
} from '../lib/edgeSwipeBack'

const SETTLE_MS = 220
const COMMIT_MIN_MS = 120
const COMMIT_MAX_MS = 280
const SETTLE_EASING = 'cubic-bezier(0.25, 0.8, 0.25, 1)'
const COMMIT_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'

interface Options {
  enabled: boolean
  panelRef: RefObject<HTMLElement | null>
  backdropRef: RefObject<HTMLElement | null>
  onOpen: () => void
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
 * 屏幕上半的左缘右滑打开侧边栏：手指拖动时面板与遮罩在合成层跟手，
 * 松手按阈值或甩速决定开 / 回弹。下半区让位给分类横滑（FeedScreen 的
 * ignoreStart 在同区域让位），与阅读器的边缘返回手势分区互补。
 */
export function useEdgeSwipeOpenDrawer({
  enabled,
  panelRef,
  backdropRef,
  onOpen,
  onDragChange,
  reduced,
}: Options): void {
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const onDragChangeRef = useRef(onDragChange)
  onDragChangeRef.current = onDragChange

  useEffect(() => {
    if (!enabled) return

    let active: ActiveGesture | null = null
    let dragX = 0
    let pendingX = 0
    let frame = 0
    let completionTimer = 0
    let transitionEnd: ((event: TransitionEvent) => void) | null = null

    const width = () => panelRef.current?.clientWidth || window.innerWidth || 320

    // 内联 transform 以「关 = -width」为原点；遮罩透明度随进度 0→1。
    const paint = (value: number) => {
      dragX = value
      const panel = panelRef.current
      const backdrop = backdropRef.current
      const w = width()
      // Tailwind v4 的 -translate-x-full 落在独立 translate 属性上，会与内联
      // transform 叠加；跟手期间必须同时把 translate 归零，否则双重位移。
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

    const renderFrame = () => {
      frame = 0
      paint(pendingX)
    }
    const schedule = (value: number) => {
      pendingX = value
      if (!frame) frame = window.requestAnimationFrame(renderFrame)
    }
    const cancelFrame = () => {
      if (!frame) return
      window.cancelAnimationFrame(frame)
      frame = 0
    }

    const cancelCompletion = () => {
      if (completionTimer) window.clearTimeout(completionTimer)
      completionTimer = 0
      if (transitionEnd) {
        const panel = panelRef.current
        if (panel) panel.removeEventListener('transitionend', transitionEnd)
      }
      transitionEnd = null
    }

    const animateTo = (
      target: number,
      duration: number,
      easing: string,
      complete: () => void,
    ) => {
      cancelFrame()
      cancelCompletion()
      paint(dragX)
      const panel = panelRef.current
      if (!panel) {
        complete()
        return
      }
      panel.style.transition = 'none'
      void panel.offsetWidth
      if (duration === 0) {
        paint(target)
        complete()
        return
      }
      let completed = false
      const finish = () => {
        if (completed) return
        completed = true
        cancelCompletion()
        complete()
      }
      transitionEnd = (event) => {
        if (event.target === panel && event.propertyName === 'transform') finish()
      }
      panel.addEventListener('transitionend', transitionEnd)
      completionTimer = window.setTimeout(finish, duration + 50)
      panel.style.transition = `transform ${duration}ms ${easing}`
      paint(target)
    }

    const settle = () => {
      if (dragX <= -width() || reduced) {
        clearInline()
        onDragChangeRef.current(false)
        return
      }
      animateTo(-width(), SETTLE_MS, SETTLE_EASING, () => {
        clearInline()
        onDragChangeRef.current(false)
      })
    }

    const commit = (releaseVelocity: number) => {
      const velocity = Math.max(0.9, releaseVelocity)
      const target = 0
      const remaining = Math.max(0, target - dragX)
      const duration = reduced || remaining <= width() * 0.02
        ? 0
        : Math.round(
            Math.min(
              COMMIT_MAX_MS,
              Math.max(COMMIT_MIN_MS, Math.min(remaining / velocity, (remaining / width()) * 320)),
            ),
          )
      animateTo(target, duration, COMMIT_EASING, () => {
        // 内联样式由 NavDrawer 在 open 生效后的 effect 清除，避免中间帧跳回关位。
        onOpenRef.current()
        // commit 路径也必须结束拖拽态：否则 dragging 停在 true，抽屉关闭后
        // 门户层（mounted || dragging）常驻，透明全屏容器吞掉全部点击与滚动。
        onDragChangeRef.current(false)
      })
    }

    const addSample = (sample: GestureSample) => {
      if (!active) return
      active.samples.push(sample)
      const cutoff = sample.t - 100
      while (active.samples.length > 2 && active.samples[1].t < cutoff) {
        active.samples.shift()
      }
    }

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return
      if (active) return
      const touch = event.touches.item(0)
      if (!touch) return
      if (!isDrawerEdgeStart(touch.clientX, touch.clientY, window.innerHeight)) return
      const panel = panelRef.current
      if (panel) {
        panel.style.transition = 'none'
        paint(-width())
      }
      active = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        lock: 'none',
        samples: [{ x: touch.clientX, t: event.timeStamp }],
      }
      onDragChangeRef.current(true)
    }

    const onTouchMove = (event: TouchEvent) => {
      if (!active || active.id !== event.changedTouches.item(0)?.identifier) return
      const touch = Array.from(event.touches).find((item) => item.identifier === active?.id)
      if (!touch) {
        settle()
        return
      }
      const dx = touch.clientX - active.startX
      const dy = touch.clientY - active.startY
      if (active.lock === 'none') {
        const lock = resolveLock(dx, dy)
        if (lock === 'none') return
        if (lock === 'vertical' || dx <= 0) {
          active = null
          clearInline()
          onDragChangeRef.current(false)
          return
        }
        active.lock = 'horizontal'
        // 跟手期间关掉 class transition，否则每帧 paint 都被补间成橡皮筋。
        const panel = panelRef.current
        const backdrop = backdropRef.current
        if (panel) panel.style.transition = 'none'
        if (backdrop) backdrop.style.transition = 'none'
      }
      if (event.cancelable) event.preventDefault()
      addSample({ x: touch.clientX, t: event.timeStamp })
      schedule(-width() + clampDragX(dx, width()))
    }

    const onTouchEnd = (event: TouchEvent) => {
      const current = active
      if (!current) return
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === current.id)
      if (!touch) return
      if (current.lock !== 'horizontal') {
        active = null
        clearInline()
        onDragChangeRef.current(false)
        return
      }
      addSample({ x: touch.clientX, t: event.timeStamp })
      cancelFrame()
      const offset = -width() + clampDragX(touch.clientX - current.startX, width())
      paint(offset)
      const releaseVelocity = velocityX(current.samples)
      active = null
      // 进度 ≥  COMMIT 阈值或甩速：开；否则回弹。
      if (shouldCommit(offset + width(), releaseVelocity, width())) commit(releaseVelocity)
      else settle()
    }

    const onTouchCancel = () => {
      if (!active) return
      active = null
      settle()
    }

    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd)
    window.addEventListener('touchcancel', onTouchCancel)

    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchCancel)
      cancelFrame()
      cancelCompletion()
      if (active) {
        active = null
        clearInline()
        onDragChangeRef.current(false)
      }
    }
  }, [enabled, panelRef, backdropRef, reduced])
}