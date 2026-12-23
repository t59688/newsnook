/** Only the composited player layer moves. Its parent stays opaque black. */
export function animateStage(layer: HTMLElement, inline: DOMRect | null, exiting: boolean) {
  if (!inline?.width || !inline.height || !layer.animate || document.hidden ||
      document.documentElement.dataset.eink === '1' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null

  const x = inline.left + inline.width / 2 - window.innerWidth / 2
  const y = inline.top + inline.height / 2 - window.innerHeight / 2
  const turn = layer.dataset.stageTurn === '270' ? -90 : layer.dataset.stageTurn === '90' ? 90 : 0
  const width = turn ? window.innerHeight : window.innerWidth
  const height = turn ? window.innerWidth : window.innerHeight
  // Match the visible object-contain video, not the black letterbox around it.
  const video = layer.querySelector('video')
  const aspect = video?.videoWidth && video.videoHeight
    ? video.videoWidth / video.videoHeight
    : inline.width / inline.height
  const scale = Math.min(inline.width, inline.height * aspect) / Math.min(width, height * aspect)
  const small = { transform: `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) rotate(0deg) scale(${scale})` }
  const large = { transform: `translate(-50%, -50%) translate3d(0, 0, 0) rotate(${turn}deg) scale(1)` }
  return layer.animate(exiting ? [large, small] : [small, large], {
    duration: exiting ? 180 : 220,
    easing: 'cubic-bezier(.2, 0, 0, 1)',
    fill: exiting ? 'forwards' : 'none',
  })
}

/** A backgrounded WebView may suspend its animation timeline during Back. */
export function waitForStage(animation: Animation) {
  return new Promise<void>(resolve => {
    const finish = () => {
      window.clearTimeout(timeout)
      animation.onfinish = animation.oncancel = null
      resolve()
    }
    const timeout = window.setTimeout(finish, 260)
    // Older Android WebViews have animation events but no finished promise.
    animation.onfinish = animation.oncancel = finish
  })
}
