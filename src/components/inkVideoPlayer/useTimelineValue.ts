import { useState, useSyncExternalStore } from 'react'

/**
 * A local, per-player sample. Engine, resume and seek paths keep writing even
 * with hidden chrome; only the visible readout subscribes. Keeping the setter
 * stable also prevents a chrome change from reconnecting the playback engine.
 */
function createTimelineSample() {
  let value = 0
  const subscribers = new Set<() => void>()
  return {
    read: () => value,
    write(next: number) {
      if (Object.is(value, next)) return
      value = next
      for (const notify of subscribers) notify()
    },
    subscribe(notify: () => void) {
      subscribers.add(notify)
      return () => { subscribers.delete(notify) }
    },
  }
}

export type TimelineSample = ReturnType<typeof createTimelineSample>

const inactive = () => () => {}

export function useTimelineValue(visible: boolean) {
  const [sample] = useState(createTimelineSample)
  const value = useSyncExternalStore(visible ? sample.subscribe : inactive, sample.read, sample.read)
  return [value, sample.write, sample] as const
}
