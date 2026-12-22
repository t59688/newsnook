import { useCallback, useEffect, useRef, useState } from 'react'
import { CMS_STARTER_SELECTION_KEY, readCmsStarterIds, updateCmsStarterIds } from './starterSelection'

export function useCmsStarterSelection() {
  const [ids, setIds] = useState(readCmsStarterIds)
  const current = useRef(ids)
  const update = useCallback((id: string, enabled: boolean): boolean => {
    const next = updateCmsStarterIds(undefined, current.current, id, enabled)
    if (!next) return false
    current.current = next
    setIds(next)
    return true
  }, [])
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CMS_STARTER_SELECTION_KEY && event.key !== null) return
      const next = readCmsStarterIds()
      current.current = next
      setIds(next)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  return [ids, update] as const
}
