import { animate, type JSAnimation } from 'animejs'

export type ScrollAnimator = {
  to: (el: HTMLElement, axis: 'left' | 'top', target: number, smooth: boolean, duration?: number) => void
  cancel: () => void
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Crisp, interruptible scroll animator powered by anime.js v4.
 * Replaces Chromium's sluggish ~550ms native smooth scroll with a decisive
 * 210ms ease-out-quart deceleration that cancels immediately on touch/wheel.
 */
export function createScrollAnimator(): ScrollAnimator {
  let active: JSAnimation | null = null

  const cancel = () => {
    if (active) {
      active.pause()
      active = null
    }
  }

  const to = (el: HTMLElement, axis: 'left' | 'top', target: number, smooth: boolean, duration = 210) => {
    cancel()
    const max = axis === 'left' ? Math.max(0, el.scrollWidth - el.clientWidth) : Math.max(0, el.scrollHeight - el.clientHeight)
    const clamped = Math.min(max, Math.max(0, Math.round(target)))
    const start = axis === 'left' ? el.scrollLeft : el.scrollTop
    if (!smooth || prefersReducedMotion() || Math.abs(clamped - start) < 2) {
      if (axis === 'left') el.scrollLeft = clamped
      else el.scrollTop = clamped
      return
    }
    const state = { pos: start }
    active = animate(state, {
      pos: clamped,
      duration,
      ease: 'out(4)',
      onUpdate: () => {
        if (axis === 'left') el.scrollLeft = state.pos
        else el.scrollTop = state.pos
      },
      onComplete: () => {
        if (axis === 'left') el.scrollLeft = clamped
        else el.scrollTop = clamped
        active = null
      },
    })
  }

  return { to, cancel }
}

/**
 * GPU-composited directional slide for chapter / single-page turns.
 * Only animates transform + opacity, then cleans inline styles immediately.
 */
export function animatePageTurn(el: HTMLElement | null, direction: 1 | -1, smooth: boolean): JSAnimation | null {
  if (!el || !smooth || prefersReducedMotion()) return null
  const offset = direction > 0 ? 18 : -18
  return animate(el, {
    translateX: [offset, 0],
    opacity: [0.72, 1],
    duration: 185,
    ease: 'out(4)',
    onComplete: () => {
      if (el.isConnected) {
        el.style.transform = ''
        el.style.opacity = ''
      }
    },
  })
}
