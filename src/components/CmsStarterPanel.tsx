import { useId, useState } from 'react'
import { ChevronDown, ChevronRight, Clapperboard, Film, Layers } from 'lucide-react'
import type { CmsStarterOption } from '../features/siteCatalog/starterSelection'

const TOPIC_ICON = { 'movies-and-tv': Layers, classics: Clapperboard }

interface CmsStarterPanelProps {
  items: readonly CmsStarterOption[]
  defaultExpanded: boolean
  onToggle: (id: string, enabled: boolean) => boolean
  onOpenSite?: (id: string) => void
}

/** Same guide in the Scenes drawer and the layout switcher. Opening never toggles a site. */
export function CmsStarterPanel({ items, defaultExpanded, onToggle, onOpenSite }: CmsStarterPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [failed, setFailed] = useState(false)
  const sectionId = useId()
  const enabledCount = items.filter(item => item.state === 'on').length
  return (
    <section className="cms-starter" aria-label="影视入门站点">
      <header className="cms-starter-header">
        <button type="button" className="cms-starter-overview" aria-expanded={expanded} aria-controls={sectionId}
          onClick={() => setExpanded(value => !value)}>
          <span className="cms-starter-mark"><Film size={18} aria-hidden="true" /></span>
          <strong>影视入门站点</strong>
          <span className="cms-starter-count">{enabledCount} 个已开启</span>
          <ChevronDown className="cms-starter-chevron" size={16} aria-hidden="true" />
        </button>
      </header>
      <div id={sectionId} hidden={!expanded}>
        <p className="cms-starter-intro">打开开关，将常看的电影和剧集片库加入站点列表。</p>
        <ul className="cms-starter-list" aria-label="可开启的站点">
          {items.map(item => {
            const Icon = TOPIC_ICON[item.topic]
            const on = item.state === 'on'
            const canOpen = on && onOpenSite
            return (
              <li key={item.id} className="cms-starter-row" data-state={item.state}>
                <span className="cms-starter-site-mark"><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span>
                <div className="cms-starter-copy">
                  <div className="cms-starter-title">
                    {canOpen ? <button type="button" aria-label={'打开 ' + item.name} onClick={() => onOpenSite(item.id)}>
                      <span>{item.name}</span><ChevronRight size={13} aria-hidden="true" />
                    </button> : <strong>{item.name}</strong>}
                    <span className="cms-starter-category">{item.category}</span>
                  </div>
                  <p title={item.domain}>{item.description}</p>
                </div>
                {item.state === 'custom' ? <span className="cms-starter-existing">已自定义</span> : (
                  <button type="button" role="switch" aria-checked={on} aria-label={'开启 ' + item.name}
                    className="cms-starter-toggle" onClick={() => setFailed(!onToggle(item.id, !on))}>
                    <span aria-hidden="true" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {failed && <p className="cms-starter-error" role="alert">设置没有保存，请重试。</p>}

      </div>
    </section>
  )
}
