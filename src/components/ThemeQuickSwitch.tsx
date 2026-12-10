import { useEffect } from 'react'
import { Check, MonitorSmartphone, Moon, Sun } from 'lucide-react'

import { useReducedMotion } from '../hooks/useReducedMotion'
import {
  THEME_MODES,
  THEME_SCHEMES,
  type ResolvedTheme,
  type ThemeMode,
  type ThemeScheme,
} from '../lib/theme'

interface Props {
  theme: ThemeMode
  resolvedTheme: ResolvedTheme
  scheme: ThemeScheme
  onPickTheme: (mode: ThemeMode) => void
  onPickScheme: (scheme: ThemeScheme) => void
  onClose: () => void
}

const rowClass =
  'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-paper-muted transition-colors hover:bg-ink/60 hover:text-paper'

/**
 * 快速换肤面板：底栏贴屏幕下缘，故面板向上展开。
 * 阅读模式（跟随系统 / 昼读 / 夜读）+ 风格方案（印面取色点 + 名称），点选即应用并收起。
 */
export function ThemeQuickSwitch({ theme, resolvedTheme, scheme, onPickTheme, onPickScheme, onClose }: Props) {
  const reduced = useReducedMotion()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div
        role="menu"
        aria-label="快速切换主题"
        className="absolute inset-x-2 bottom-full z-40 mb-2 rounded-xl border border-haze bg-ink-raised p-2 shadow-lg"
        style={reduced ? undefined : { animation: 'theme-pop 120ms var(--ease-ink, ease-out)' }}
      >
        <style>{`@keyframes theme-pop { from { transform: translate3d(0, 6px, 0); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
        <p className="px-2 pb-1 font-mono text-[10px] tracking-[0.08em] text-paper-muted">阅读模式</p>
        {THEME_MODES.map((mode) => (
          <button
            key={mode.id}
            type="button"
            role="menuitemradio"
            aria-checked={theme === mode.id}
            className={rowClass}
            onClick={() => { onPickTheme(mode.id); onClose() }}
          >
            {mode.id === 'system' ? (
              <MonitorSmartphone size={14} strokeWidth={1.7} aria-hidden />
            ) : mode.id === 'dark' ? (
              <Moon size={14} strokeWidth={1.7} aria-hidden />
            ) : (
              <Sun size={14} strokeWidth={1.7} aria-hidden />
            )}
            <span className="flex-1 text-[12.5px]">{mode.label}</span>
            <span className="font-mono text-[10px] text-paper-faint">{mode.caption}</span>
            {theme === mode.id && <Check size={13} strokeWidth={2} className="text-cinnabar-fg" aria-hidden />}
          </button>
        ))}
        <p className="px-2 pt-2 pb-1 font-mono text-[10px] tracking-[0.08em] text-paper-muted">风格方案</p>
        <div className="grid grid-cols-2 gap-1">
          {THEME_SCHEMES.map((item) => {
            const swatch = item.swatch[resolvedTheme]
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={scheme === item.id}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-paper-muted transition-colors hover:bg-ink/60 hover:text-paper"
                onClick={() => { onPickScheme(item.id); onClose() }}
              >
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-haze"
                  style={{ background: swatch.ink }}
                  aria-hidden
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: swatch.accent }} />
                </span>
                <span className="truncate text-[12px]">{item.label}</span>
                {scheme === item.id && <Check size={12} strokeWidth={2} className="ml-auto shrink-0 text-cinnabar-fg" aria-hidden />}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}