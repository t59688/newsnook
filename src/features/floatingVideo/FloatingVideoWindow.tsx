import { useLayoutEffect, useRef, type RefObject } from 'react'
import { GripVertical, PictureInPicture2, X } from 'lucide-react'
import { useWindowGesture } from './useWindowGesture'
import type { FloatingVideoBounds } from './nativeSurfaceCoordinator'
import type { WindowRect } from './types'

/** Video-first, app-scoped floating player. The slot always retains the same media node. */
export function FloatingVideoWindow({ title, active, hidden, domFullscreen, chrome, onReveal, slotRef, onRestore, onClose, onBoundsChange, restoredRect }: {
  title: string
  chrome: import('./context').WindowChrome
  onReveal: () => void
  active: boolean
  hidden: boolean
  domFullscreen: boolean
  slotRef: RefObject<HTMLDivElement | null>
  onRestore: () => void
  onClose: () => void
  onBoundsChange?: (bounds: FloatingVideoBounds) => void
  restoredRect?: WindowRect
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const { rect, drag, resize, pinch, tip } = useWindowGesture(rootRef, slotRef, hidden, restoredRect)
  // A transformed browser owner may shift the fixed frame. Measure that owner
  // offset once, not a getBoundingClientRect layout read on every drag frame.
  const hostOffset = useRef({ x: 0, y: 0 })
  useLayoutEffect(() => {
    if (!active || hidden || domFullscreen) return
    const bounds = rootRef.current?.getBoundingClientRect()
    if (bounds && bounds.width > 0 && bounds.height > 0)
      hostOffset.current = { x: bounds.left - rect.x, y: bounds.top - rect.y }
    // A portal target change remounts this window and remeasures its owner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, hidden, domFullscreen])
  // Native browser is a second Android WebView above this DOM. Keep a rounded
  // touch-through cutout aligned to the player without resizing the webpage.
  useLayoutEffect(() => {
    if (!active || hidden || domFullscreen || !onBoundsChange) return
    onBoundsChange({
      left: rect.x + hostOffset.current.x, top: rect.y + hostOffset.current.y,
      width: rect.width, height: rect.height,
    })
  }, [active, hidden, domFullscreen, rect, onBoundsChange])

  return <div
    data-floating-video-window={active ? '' : undefined}
    data-floating-chrome={chrome}
    data-floating-narrow={rect.width < 310 ? '' : undefined}
    aria-hidden={(hidden && !domFullscreen) || undefined}
    data-theme="dark"
    className="floating-video-window"
    ref={rootRef}
    style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, visibility: hidden ? 'hidden' : undefined }}
    {...pinch}
    onPointerDownCapture={event => {
      pinch.onPointerDownCapture(event)
      // A surface tap belongs to the player's single/double-tap recognizer.
      if (!hidden && !(event.target as Element).closest('[data-video-gesture-surface]')) onReveal()
    }}
    onPointerEnter={event => { if (event.pointerType === 'mouse' || event.pointerType === 'pen') onReveal() }}
    onFocusCapture={onReveal}
    onBlurCapture={event => { if (!(event.target as Element).closest('[data-video-stage]')) onReveal() }}
  >
    <div ref={slotRef} className="floating-video-slot" />
    <div className="floating-video-idle-grip" aria-hidden="true" />
    <header className="floating-video-chrome">
      <div role="button" tabIndex={0} aria-label="移动悬浮窗口" title="拖动移动悬浮窗口" className="floating-video-drag" {...drag}>
        <GripVertical size={14} strokeWidth={1.7} aria-hidden="true" />
        <span>{title}</span>
      </div>
      <div className="floating-video-actions">
        <button type="button" aria-label="恢复播放页" title="恢复播放页" onClick={onRestore}><PictureInPicture2 size={17} strokeWidth={1.8} /></button>
        <button type="button" aria-label="关闭悬浮播放" title="关闭" onClick={onClose}><X size={18} strokeWidth={1.8} /></button>
      </div>
    </header>
    <div role="button" tabIndex={0} aria-label="调整悬浮窗口大小" title="拖动调整窗口大小" className="floating-video-resize" {...resize}>
      <span aria-hidden="true" />
    </div>
    {tip && chrome === 'shown' && <span className="floating-video-tip" aria-hidden="true">左上拖动<br />右下缩放</span>}
  </div>
}
