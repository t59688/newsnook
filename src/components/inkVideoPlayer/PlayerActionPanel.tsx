import { useLayoutEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useBrowserDialogFocus } from '../../features/browser/useBrowserDialogFocus'

/** A stage-relative surface also works in the DOM Fullscreen top layer. */
export function PlayerActionPanel({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const panel = useBrowserDialogFocus<HTMLElement>()
  // Keep the same dialog and original opener when switching More → Speed.
  // The old item unmounts; redirect focus before the next keyboard event.
  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [panel, title])
  return (
    <div className="ink-player-option-layer" onPointerDown={event => event.stopPropagation()}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <section ref={panel} className="ink-player-options" tabIndex={-1}
        role="dialog" aria-modal="true" aria-label={title} onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}>
        <header>
          <strong>{title}</strong>
          <button type="button" aria-label={`关闭${title}`} onClick={onClose}><X size={17} /></button>
        </header>
        <div className="ink-player-option-items" onFocus={event => {
          // The shared dialog trap uses preventScroll so only this list should move.
          const row = event.target
          const list = event.currentTarget
          const bounds = list.getBoundingClientRect()
          const item = row.getBoundingClientRect()
          if (item.top < bounds.top) list.scrollTop += item.top - bounds.top
          if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom
        }}>{children}</div>
      </section>
    </div>
  )
}
