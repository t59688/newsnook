import { useLayoutEffect, useState } from 'react'

export function useMediaQuery(query: string, paused = false): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  )

  useLayoutEffect(() => {
    if (paused) return
    const media = window.matchMedia(query)
    const onChange = () => setMatches(media.matches)
    setMatches(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [query, paused])

  return matches
}

export function useIsDesktop(paused = false): boolean {
  return useMediaQuery('(min-width: 768px)', paused)
}

/**
 * 应用 chrome 断点：与 TabBar / DesktopSidebar 的 Tailwind lg 断点（1024px）对齐。
 * 注意与 768px 的 useIsDesktop 区分——后者用于内容排版（卡片/头条变体）。
 */
export function useIsWide(): boolean {
  return useMediaQuery('(min-width: 1024px)')
}
