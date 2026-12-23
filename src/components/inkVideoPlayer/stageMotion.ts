/** Only the composited player layer moves. Its parent stays opaque black. */
export function animateStage(layer: HTMLElement, origin: { rect: DOMRect; landscape: boolean } | null, exiting: boolean) {
  const inline = origin?.rect
  if (!origin || !inline?.width || !inline.height || !layer.animate || document.hidden ||
      document.documentElement.dataset.eink === '1' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null

  const { innerWidth: width, innerHeight: height } = window
  // The inline bounds belong to the old viewport after a system rotation.
  const changedAxis = origin.landscape !== (width > height)
  const x = changedAxis ? 0 : inline.left + inline.width / 2 - width / 2
  const y = changedAxis ? 0 : inline.top + inline.height / 2 - height / 2
  // Match the visible object-contain video, not the black letterbox around it.
  const video = layer.querySelector('video')
  const aspect = video?.videoWidth && video.videoHeight
    ? video.videoWidth / video.videoHeight
    : inline.width / inline.height
  const scale = changedAxis ? 0.92 : Math.min(inline.width, inline.height * aspect) / Math.min(width, height * aspect)
  const small = { transform: `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) scale(${scale})` }
  const large = { transform: `translate(-50%, -50%) translate3d(0, 0, 0) scale(1)` }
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
