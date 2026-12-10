/** UI telemetry only: the native service owns the session even when the WebView sleeps. */
export function startVisiblePoll(
  read: () => Promise<void>,
  delay: number,
  visibility: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
  schedule: (work: () => void, ms: number) => number = (work, ms) => window.setTimeout(work, ms),
  cancel: (id: number) => void = id => window.clearTimeout(id),
) {
  let timer: number | undefined
  let closed = false
  let busy = false
  const clear = () => { if (timer !== undefined) cancel(timer); timer = undefined }
  const tick = async () => {
    clear()
    if (closed || busy || visibility.hidden) return
    busy = true
    try { await read() } finally {
      busy = false
      if (!closed && !visibility.hidden) timer = schedule(tick, delay)
    }
  }
  const changed = () => { if (visibility.hidden) clear(); else void tick() }
  visibility.addEventListener('visibilitychange', changed)
  void tick()
  return () => { closed = true; clear(); visibility.removeEventListener('visibilitychange', changed) }
}
