import { useCallback, useEffect, useRef, useState } from 'react'
import { setBodyPinned } from '../lib/bodyCache'
import { haptics } from '../lib/haptics'
import { editPartialLater, loadLaterSnapshot, saveLaterArticles } from '../lib/storage'
import type { Article } from '../lib/types'

/** Own explicit save/remove actions; startup bulk reconciliation remains with App. */
export function useLaterArticles(notifyCacheChange: () => void) {
  const [initial] = useState(loadLaterSnapshot)
  const [later, setLater] = useState(initial.items)
  const laterRef = useRef(later)
  useEffect(() => {
    saveLaterArticles(later, initial)
  }, [later, initial])

  const removeLater = useCallback((id: string) => {
    const next = laterRef.current.filter((item) => item.id !== id)
    if (next.length === laterRef.current.length) return true
    if (!initial.isCurrent()) return false
    if (!initial.complete && !editPartialLater(initial, id)) return false
    laterRef.current = next
    setLater(next)
    setBodyPinned(id, false)
    void haptics.tick()
    notifyCacheChange()
    return true
  }, [initial, notifyCacheChange])

  const toggleLater = useCallback((article: Article) => {
    if (laterRef.current.some((item) => item.id === article.id)) return removeLater(article.id)
    if (!initial.isCurrent()) return false
    if (!initial.complete && !editPartialLater(initial, article.id, article)) return false
    const next = [article, ...laterRef.current]
    laterRef.current = next
    setLater(next)
    // An explicit save must protect an existing body before idle reconciliation.
    setBodyPinned(article.id, true)
    void haptics.success()
    return true
  }, [initial, removeLater])

  return { later, laterRef, laterComplete: initial.complete, laterReadable: initial.readable, isLaterCurrent: initial.isCurrent, toggleLater, removeLater }
}
