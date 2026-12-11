import { Capacitor } from '@capacitor/core'
import { hydrateNativeStorage } from './storage'
import { bootMark } from './startupPerf'

// The entry imports this before evaluating App. Start the bridge reads while JS
// initializes the application graph; never mount or migrate against stale state.
let pending: Promise<void> | undefined
export function initialHydration(): Promise<void> {
  if (!pending) {
    bootMark('hydrate-start')
    pending = hydrateNativeStorage()
  }
  return pending
}

if (Capacitor.getPlatform() === 'android') void initialHydration()
