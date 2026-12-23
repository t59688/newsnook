import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import type { CatalogCapabilities } from './abilities/types'
import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'

interface Props {
  capabilities: CatalogCapabilities
  loading: boolean
  onChoose: (controlId: string, choiceId: string) => void
  onOpenOriginal: () => void
}

const DEFAULT_CHOICE_RE = /^(?:全部|不限|所有|all|any)$/i

/** UI renders observed actions only; protocol and URL construction stay in the feature layer. */
export function CatalogControls({ capabilities, loading, onChoose, onOpenOriginal }: Props) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const titleId = useId()
  const controls = capabilities.controls
  const blocked = capabilities.issues.some(
    (issue) =>
      issue.reason === 'javascript-control' ||
      issue.reason === 'session-field' ||
      issue.reason === 'unsupported-form',
  )

  useHardwareBackLayer(expanded && controls.length > 0, () => {
    setExpanded(false)
    return true
  })

  useEffect(() => {
    if (!expanded) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [expanded])

  useEffect(() => {
    if (!controls.length && expanded) setExpanded(false)
  }, [controls.length, expanded])

  if (!controls.length && !blocked) return null

  const selected = controls.flatMap((control) =>
    control.choices
      .filter((choice) => choice.selected && !DEFAULT_CHOICE_RE.test(choice.title))
      .map((choice) => choice.title),
  )

  return (
    <section className="border-t border-haze/30" aria-label="目录筛选">
      {controls.length > 0 && (
        <div className="page-x flex min-h-9.5 items-center gap-2 py-1">
          <button
            type="button"
            aria-label={expanded ? '收起筛选与排序' : '展开筛选与排序'}
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setExpanded((value) => !value)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors active:scale-95 ${
              selected.length > 0 || expanded
                ? 'border-cinnabar/45 bg-cinnabar/10 text-cinnabar-fg'
                : 'border-haze/70 bg-ink-raised text-paper hover:border-cinnabar/35'
            }`}
          >
            <SlidersHorizontal size={12.5} strokeWidth={1.9} className="shrink-0" />
            <span>筛选与排序</span>
            {selected.length > 0 && (
              <span className="rounded-full bg-cinnabar px-1.5 py-0.2 font-mono text-[9.5px] font-semibold leading-none text-white tabular-nums">
                {selected.length}
              </span>
            )}
            <ChevronDown
              size={12.5}
              className={`shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
            />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scroll-hidden">
            {selected.length > 0 ? (
              selected.map((label) => (
                <span
                  key={label}
                  className="shrink-0 rounded-full bg-paper/6 px-2 py-0.5 text-[11px] text-paper-muted"
                >
                  {label}
                </span>
              ))
            ) : (
              <span className="truncate text-[11px] text-paper-faint">
                {controls.length} 项可筛选
              </span>
            )}
          </div>
        </div>
      )}

      {blocked && !controls.length && (
        <div className="page-x flex items-center justify-between gap-2 py-1.5 text-[11px] text-paper-faint">
          <span>部分筛选需在原站操作</span>
          <button
            type="button"
            onClick={onOpenOriginal}
            className="shrink-0 rounded px-2 py-1 text-cinnabar-fg hover:bg-cinnabar/8"
          >
            打开原站
          </button>
        </div>
      )}

      {expanded &&
        controls.length > 0 &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
          >
            <div
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setExpanded(false)}
            />
            <div
              id={panelId}
              aria-busy={loading}
              className="relative z-10 flex max-h-[78vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-haze/70 bg-ink shadow-2xl sm:rounded-3xl"
            >
              {/* 顶部抓手与标题栏 */}
              <div className="flex flex-col items-center pt-2.5 pb-2">
                <div className="h-1 w-9 rounded-full bg-paper/15 sm:hidden" />
              </div>
              <div className="flex items-center justify-between border-b border-haze/45 px-4 pb-3">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal size={15} className="text-cinnabar-fg" />
                  <h2 id={titleId} className="font-display text-[15px] font-semibold text-paper">
                    筛选与排序
                  </h2>
                  {selected.length > 0 && (
                    <span className="rounded-full bg-cinnabar/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-cinnabar-fg tabular-nums">
                      已选 {selected.length}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="rounded-full bg-cinnabar px-3.5 py-1 text-[12px] font-semibold text-white active:scale-95"
                  >
                    完成
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    aria-label="关闭筛选"
                    className="inline-flex size-7 items-center justify-center rounded-full text-paper-muted hover:bg-paper/8 hover:text-paper"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              {/* 筛选维度列表 */}
              <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
                {controls.map((control) => (
                  <div
                    key={control.id}
                    data-catalog-control={control.semantic}
                    role="group"
                    aria-label={control.title}
                    className="space-y-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-paper">
                        {control.title}
                      </span>
                      {control.selection === 'multiple' && (
                        <span className="text-[10.5px] text-paper-faint">多选</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {control.choices.map((choice) => (
                        <button
                          key={choice.id}
                          type="button"
                          aria-pressed={choice.selected}
                          disabled={loading}
                          onClick={() => onChoose(control.id, choice.id)}
                          className={`min-h-8.5 max-w-full rounded-xl border px-3 py-1 text-[12.5px] leading-5 transition-all active:scale-[0.97] motion-reduce:transform-none disabled:cursor-wait disabled:opacity-50 ${
                            choice.selected
                              ? 'border-cinnabar/55 bg-cinnabar/12 font-semibold text-cinnabar-fg'
                              : 'border-haze/60 bg-ink-raised text-paper-muted hover:border-haze hover:text-paper'
                          }`}
                        >
                          {choice.title}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

                {blocked && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-haze/50 bg-ink-raised px-3 py-2 text-[11.5px] text-paper-muted">
                    <span>部分高级筛选需在原站操作</span>
                    <button
                      type="button"
                      onClick={onOpenOriginal}
                      className="shrink-0 font-medium text-cinnabar-fg hover:underline"
                    >
                      打开原站
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  )
}
