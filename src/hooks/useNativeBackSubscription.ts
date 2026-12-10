import { useEffect, useEffectEvent } from 'react'

type Attach = (dispatch: () => void) => Promise<{ remove: () => Promise<void> }>

/** Native registration lives with the shell, not with a particular route. */
export function useNativeBackSubscription(attach: Attach | null, dispatch: () => void) {
  const current = useEffectEvent(dispatch)
  useEffect(() => {
    if (!attach) return
    let live = true
    const registered = attach(() => { if (live) current() })
    return () => { live = false; void registered.then(handle => handle.remove()) }
  }, [attach])
}
