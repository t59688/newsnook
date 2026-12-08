import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'

import { useHardwareBackLayer } from '../hooks/useHardwareBackLayer'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { lockBodyScroll } from '../lib/bodyScrollLock'
import { DesktopSidebar } from './DesktopSidebar'

/** 退场动画时长（ms），与面板 transition 的 duration-[220ms] 保持一致。 */
const EXIT_MS = 220

export type NavDrawerProps = {
  open: boolean
  onClose: () => void
  /** 关闭侧边栏模式（设置回到标准模式）；抽屉同时关闭。 */
  onExitSidebarMode: () => void
} & Omit<ComponentProps<typeof DesktopSidebar>, 'variant'>

/**
 * 移动端导航抽屉：把桌面侧栏的导航模型承载到小屏布局。
 * 挂载/卸载与进出场动画在此管理；导航、分类与退出回调统一
 * 「先关抽屉、再执行原动作」。返回键经 hardwareBackStack LIFO 层
 * 优先消费，打开期间锁定背景滚动。
 */
export function NavDrawer({ open, onClose, onExitSidebarMode, ...sidebar }: NavDrawerProps) {
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    if (open) {
      setMounted(true)
      if (reduced) {
        setVisible(true)
        return
      }
      // 先让浏览器画出关闭帧，再切到开帧，CSS transition 才能接管。
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    }
    setVisible(false)
    const timer = setTimeout(() => setMounted(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [open, reduced])

  useHardwareBackLayer(open, () => {
    onClose()
    return true
  })

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    return lockBodyScroll()
  }, [open])

  useEffect(() => {
    if (!mounted) return
    if (open) {
      restoreFocusRef.current = (document.activeElement as HTMLElement | null) ?? null
      panelRef.current?.focus?.()
    } else {
      restoreFocusRef.current?.focus?.()
      restoreFocusRef.current = null
    }
  }, [open, mounted])

  if (!mounted) return null

  const closeThen = (run: () => void) => () => {
    onClose()
    run()
  }

  const panelTransition = reduced
    ? ''
    : 'transition-transform duration-[220ms] ease-[var(--ease-ink,cubic-bezier(0.22,1,0.36,1))]'
  const backdropTransition = reduced ? '' : 'transition-opacity duration-[220ms]'

  return createPortal(
    <div
      data-nav-drawer
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label="导航侧边栏"
    >
      <div
        data-nav-drawer-backdrop
        className={`absolute inset-0 bg-black/50 ${backdropTransition} ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`absolute bottom-0 left-0 top-0 focus:outline-none ${panelTransition} ${
          visible ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ paddingTop: 'var(--sat)', paddingBottom: 'var(--sab)' }}
      >
        <DesktopSidebar
          {...sidebar}
          variant="drawer"
          sourceFilter={
            sidebar.sourceFilter
              ? {
                  ...sidebar.sourceFilter,
                  onSelect: (id) => {
                    onClose()
                    sidebar.sourceFilter?.onSelect(id)
                  },
                }
              : undefined
          }
          onExitSidebarMode={closeThen(onExitSidebarMode)}
          onOpenSupport={sidebar.onOpenSupport ? closeThen(sidebar.onOpenSupport) : undefined}
          onCategoryChange={(id) => {
            onClose()
            sidebar.onCategoryChange(id)
          }}
          onNavigateHome={closeThen(sidebar.onNavigateHome)}
          onNavigateLater={closeThen(sidebar.onNavigateLater)}
          onNavigateHistory={closeThen(sidebar.onNavigateHistory)}
          onNavigateSettings={closeThen(sidebar.onNavigateSettings)}
          onNavigateAbout={closeThen(sidebar.onNavigateAbout)}
          onBrandTap={sidebar.onBrandTap ? closeThen(sidebar.onBrandTap) : undefined}
        />
      </div>
    </div>,
    document.body,
  )
}