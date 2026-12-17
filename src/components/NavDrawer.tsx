import { DrawerSceneEntry, DrawerScenes } from './DrawerScenes'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'

import { useDrawerSwipe } from '../hooks/useDrawerSwipe'
import { useHardwareBackLayer } from '../hooks/useHardwareBackLayer'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { lockBodyScroll } from '../lib/bodyScrollLock'
import { DesktopSidebar } from './DesktopSidebar'

/** 退场动画时长（ms），与面板 transition 的 duration-[220ms] 保持一致。 */
const EXIT_MS = 220

export type NavDrawerProps = {
  edgeEnabled?: boolean
  open: boolean
  onClose: () => void
  /** 边缘右滑手势提交时打开抽屉（状态归 App 持有）。 */
  onOpen: () => void
  /** 关闭侧边栏模式（设置回到标准模式）；抽屉同时关闭。 */
  onExitSidebarMode: () => void
} & Omit<ComponentProps<typeof DesktopSidebar>, 'variant'>

/**
 * 移动端导航抽屉：把桌面侧栏的导航模型承载到小屏布局。
 * 面板背景边到边延伸到状态栏之后（与原生 drawer 同构），内容按安全区内缩；
 * 上半左缘右滑跟手拉开、面板内左滑跟手收回。挂载/卸载与进出场动画在此管理；
 * 导航、分类与退出回调统一「先关抽屉、再执行原动作」。返回键经
 * hardwareBackStack LIFO 层优先消费，打开期间锁定背景滚动。
 */
export function NavDrawer({ edgeEnabled = true, open, onClose, onOpen, onExitSidebarMode, ...sidebar }: NavDrawerProps) {
  const [scenes, setScenes] = useState(false)
  const innerBack = useRef<(() => void) | null>(null)
  const returnToScenesTrigger = useRef(false)
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const [dragging, setDragging] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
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

  // open 生效即结束拖拽态：门户层挂载条件是 mounted || dragging，
  // dragging 残留会让透明全屏容器在关闭后继续吞点击与滚动。
  useEffect(() => {
    if (open) setDragging(false)
  }, [open])

  // 手势提交后内联样式要等 visible 生效（class 切到开帧）再清除，
  // 否则中间帧会按关帧 class 跳位；settle 路径由手势 hook 自行清理。
  useEffect(() => {
    if (!open || !visible) return
    const panel = panelRef.current
    const backdrop = backdropRef.current
    if (panel) {
      panel.style.transition = ''
      panel.style.transform = ''
      panel.style.translate = ''
    }
    if (backdrop) {
      backdrop.style.transition = ''
      backdrop.style.opacity = ''
    }
  }, [open, visible])

  useEffect(() => { if (!open) setScenes(false) }, [open])
  const backToNav = () => { returnToScenesTrigger.current = true; setScenes(false) }
  useLayoutEffect(() => {
    if (!scenes && open && returnToScenesTrigger.current) {
      panelRef.current?.querySelector<HTMLButtonElement>('[data-scene-trigger]')?.focus()
    }
    returnToScenesTrigger.current = false
  }, [scenes, open])
  const backOneLevel = () => { if (scenes && innerBack.current) innerBack.current(); else onClose() }

  useDrawerSwipe({
    enabled: !scenes,
    edgeEnabled,
    open,
    panelRef,
    backdropRef,
    onOpen,
    onClose,
    onDragChange: setDragging,
    reduced,
  })

  useHardwareBackLayer(open, () => {
    backOneLevel()
    return true
  })

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
      if (dialogs[dialogs.length - 1]?.hasAttribute('data-nav-drawer')) { event.preventDefault(); backOneLevel() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, scenes, onClose])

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

  // open 生效与 mounted 置位之间有一帧空档（状态批处理），若只认 mounted
  // 门户会闪卸载：面板成新 DOM 节点、内联跟手样式丢失，按关帧跳位再弹回。
  if (!open && !mounted && !dragging) return null

  const closeThen = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => {
    onClose()
    run(...args)
  }

  const panelTransition = reduced
    ? ''
    : 'transition-transform duration-[220ms] ease-[var(--ease-ink,cubic-bezier(0.22,1,0.36,1))]'
  const backdropTransition = reduced ? '' : 'transition-opacity duration-[220ms]'

  return createPortal(
    <div
      data-nav-drawer
      className="fixed inset-0 z-[70]"
      style={{ pointerEvents: open ? undefined : 'none' }}
      role="dialog"
      aria-modal="true"
      aria-label="导航侧边栏"
    >
      <div
        ref={backdropRef}
        data-nav-drawer-backdrop
        className={`absolute inset-0 bg-black/50 ${backdropTransition} ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        // 面板本体带背景：边到边覆盖状态栏 / 导航栏之后的区域（原生 drawer 同构），
        // 内容靠内层 wrapper 的安全区 padding 内缩，顶栏 strip 不再露出遮罩。
        className={`bg-ink absolute bottom-0 left-0 top-0 focus:outline-none ${panelTransition} ${
          visible ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* 边到边：面板背景延伸到状态栏之后，内容按安全区内缩（原生 drawer 同构） */}
        <div className="h-full" style={{ paddingTop: 'var(--sat)', paddingBottom: 'var(--sab)' }}>
          <div hidden={scenes} className="h-full">
          <DesktopSidebar
            {...sidebar}
            variant="drawer"
            drawerScenesEntry={sidebar.presetSwitcher && <DrawerSceneEntry model={sidebar.presetSwitcher}
              show={() => setScenes(true)} />}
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
            onNavigateBooks={closeThen(sidebar.onNavigateBooks)}
            onNavigateLater={closeThen(sidebar.onNavigateLater)}
            onNavigateHistory={closeThen(sidebar.onNavigateHistory)}
            onNavigateSettings={closeThen(sidebar.onNavigateSettings)}
            onNavigateAbout={closeThen(sidebar.onNavigateAbout)}
            onBrandTap={sidebar.onBrandTap ? closeThen(sidebar.onBrandTap) : undefined}
          />
          </div>
          {scenes && sidebar.presetSwitcher && <DrawerScenes model={sidebar.presetSwitcher}
            back={backToNav} close={onClose} backRef={innerBack} />}
        </div>
      </div>
    </div>,
    document.body,
  )
}