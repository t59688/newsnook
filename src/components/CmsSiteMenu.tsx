import { useRef, useState } from 'react'
import { CircleHelp, Ellipsis, Plus } from 'lucide-react'
import type { Point } from '../lib/contextActions'
import { ContextActionMenu } from './ContextActionMenu'

interface Props {
  onAdd?: () => void
  onHelp?: () => void
}

/** Settings for the CMS group, not for the starter recommendations. */
export function CmsSiteMenu({ onAdd, onHelp }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = useRef(false)
  const [anchor, setAnchor] = useState<Point | null>(null)
  const actions = [
    ...(onAdd ? [{ id: 'cms-add', label: '添加影视站点', icon: Plus, onSelect: () => { selected.current = true; onAdd() } }] : []),
    ...(onHelp ? [{ id: 'cms-help', label: 'CMS 站点说明', icon: CircleHelp, onSelect: () => { selected.current = true; onHelp() } }] : []),
  ]
  if (!actions.length) return null
  return <>
    <button
      ref={trigger}
      type="button"
      aria-label="CMS 站点菜单"
      aria-haspopup="menu"
      aria-expanded={anchor !== null}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-paper-muted transition-colors hover:border-haze hover:bg-paper/6 hover:text-paper active:bg-paper/10"
      onClick={(event) => {
        selected.current = false
        const bounds = event.currentTarget.getBoundingClientRect()
        setAnchor({ x: bounds.right, y: bounds.bottom })
      }}
    >
      <Ellipsis size={19} strokeWidth={1.9} aria-hidden="true" />
    </button>
    {anchor && <ContextActionMenu open anchor={anchor} title="CMS 站点" actions={actions} onClose={() => {
      setAnchor(null)
      if (!selected.current) trigger.current?.focus({ preventScroll: true })
    }} />}
  </>
}
