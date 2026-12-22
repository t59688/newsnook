import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Network } from '@capacitor/network'

import { getConnectionType } from '../lib/networkStatus'

export function useNetworkStatus(): { connectionType: string | null } {
  const [connectionType, setConnectionType] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let receivedChange = false
    void getConnectionType().then((type) => {
      if (!cancelled && !receivedChange) setConnectionType(type)
    })

    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Network')) {
      return () => {
        cancelled = true
      }
    }

    let remove: (() => void) | undefined
    void Network.addListener('networkStatusChange', (status) => {
      receivedChange = true
      if (!cancelled) setConnectionType(status.connectionType ?? null)
    }).then((handle) => {
      if (cancelled) {
        void handle.remove()
        return
      }
      remove = () => {
        void handle.remove()
      }
    }).catch(() => undefined)

    return () => {
      cancelled = true
      remove?.()
    }
  }, [])

  return { connectionType }
}
