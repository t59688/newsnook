import { useEffect, useState } from 'react'
type NativeDrawBridge = { requestAfterFirstDraw?: () => void }
function bridge() { return (window as Window & { NewsNookNative?: NativeDrawBridge }).NewsNookNative }
export function supportsDrawNotification() { return typeof window !== 'undefined' && typeof bridge()?.requestAfterFirstDraw === 'function' }
let pending: Promise<void> | undefined
function waitForDraw() {
  if (!supportsDrawNotification()) return Promise.resolve()
  return pending ??= new Promise<void>(resolve => {
    const resume = () => {
      window.clearTimeout(watchdog)
      window.removeEventListener('newsnook:after-first-draw', resume)
      resolve()
    }
    // Recovery only: a missed callback must not suppress background work forever.
    const watchdog = window.setTimeout(resume, 2500)
    window.addEventListener('newsnook:after-first-draw', resume)
    try { bridge()!.requestAfterFirstDraw!() } catch { resume() }
  })
}
// Browser paint remains the UI readiness contract. Only optional work waits here.
export function useAfterFirstDraw(ready: boolean) {
  const native = supportsDrawNotification()
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (!ready || !native) return
    let mounted = true
    void waitForDraw().then(() => { if (mounted) setDrawn(true) })
    return () => { mounted = false }
  }, [ready,native])
  return ready && (!native || drawn)
}