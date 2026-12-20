import { useEffect, useState, useSyncExternalStore } from 'react'
import type { TimelineSample } from './useTimelineValue'
import { PlayerBatteryIcon } from './PlayerBatteryIcon'
import { subscribeBatteryStatus, type BatteryStatus } from '../../lib/batteryStatus'

// Floating playback keeps a live progress line without repainting hidden controls.
export function MiniProgress({ sample, duration }: { sample: TimelineSample; duration: number }) {
  const position = useSyncExternalStore(sample.subscribe, sample.read, sample.read)
  const progress = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0
  return <div data-mini-progress="" aria-hidden="true"><span style={{ width: `${progress * 100}%` }} /></div>
}

function currentMinute() {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/** Only mounted in wide fullscreen chrome. Tick on minute boundaries, not every second. */
export function PlayerClock() {
  const [clock, setClock] = useState(currentMinute)
  useEffect(() => {
    let timer: ReturnType<typeof window.setTimeout>
    const schedule = () => {
      timer = window.setTimeout(() => {
        setClock(currentMinute())
        schedule()
      }, 60_000 - (Date.now() % 60_000))
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [])
  return clock
}

export function PlayerBattery() {
  const [battery, setBattery] = useState<BatteryStatus | null>(null)
  useEffect(() => subscribeBatteryStatus(setBattery), [])
  return <PlayerBatteryIcon status={battery} />
}
