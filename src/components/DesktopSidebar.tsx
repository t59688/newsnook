import type { ReactNode } from 'react'
import { memo, useState } from 'react'
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  Coffee,
  History,
  Info,
  Newspaper,
  Palette,
  PanelLeftClose,
  Settings,
} from 'lucide-react'

import { PresetSwitcher, type PresetSwitcherProps } from './PresetSwitcher'
import { BrandLogo } from './BrandLogo'
import { ThemeQuickSwitch } from './ThemeQuickSwitch'
import { chineseDate } from '../lib/time'
import type { CategoryId, NewsCategory } from '../sources/categories'
import type { NewsSource } from '../sources/registry'
import { THEME_SCHEMES, type ThemeMode, type ThemeScheme } from '../lib/theme'
import type { TabKey } from './TabBar'

interface Props {
  drawerScenesEntry?: ReactNode
  categories: NewsCategory[]
  activeCategoryId: CategoryId
  onCategoryChange: (id: CategoryId) => void
  activeTab: TabKey
  settingsRouteName: string | null
  laterCount: number
  historyCount: number
  theme: ThemeMode
  resolvedTheme: 'light' | 'dark'
  onToggleTheme: () => void
  /** 快速换肤：风格方案当前值与选择回调；缺省时底栏主题按钮退回单击切换明暗。 */
  scheme?: ThemeScheme
  onPickTheme?: (mode: ThemeMode) => void
  onPickScheme?: (scheme: ThemeScheme) => void
  hasUpdate?: boolean
  presetSwitcher?: Omit<PresetSwitcherProps, 'variant'>
  onNavigateHome: () => void
  onNavigateBooks: () => void
  onNavigateLater: () => void
  onNavigateHistory: () => void
  onNavigateSettings: () => void
  onNavigateAbout: () => void
  onBrandTap?: () => void
  /** 桌面侧栏常驻（默认）；drawer 变体由移动端 NavDrawer 承载。 */
  variant?: 'desktop' | 'drawer'
  /** 提供时在底部工具栏上方渲染「退出侧边栏模式」入口（仅 drawer 变体使用）。 */
  onExitSidebarMode?: () => void
  /**
   * 仅 drawer 变体：当前分类的信源筛选区（「全部」+ 各信源，点按即筛选）。
   * 桌面布局已有顶栏信源栏，不重复提供；单信源分类不显示（单选无选择意义）。
   */
  sourceFilter?: {
    sources: NewsSource[]
    selectedSourceId: string | null
    onSelect: (sourceId: string | null) => void
  }
  /** 信源区折叠态；配合 onToggleSourcesCollapsed 提供折叠开关。 */
  sourcesCollapsed?: boolean
  onToggleSourcesCollapsed?: () => void
  /** 提供时底部工具条插入「打赏」快捷 chip（抽屉与桌面侧栏同构）。 */
  onOpenSupport?: () => void
}

export const DesktopSidebar = memo(function DesktopSidebar({
  categories,
  activeCategoryId,
  onCategoryChange,
  activeTab,
  settingsRouteName,
  laterCount,
  historyCount,
  resolvedTheme,
  onToggleTheme,
  theme,
  scheme,
  onPickTheme,
  onPickScheme,
  hasUpdate,
  presetSwitcher,
  drawerScenesEntry,
  onNavigateHome,
  onNavigateBooks,
  onNavigateLater,
  onNavigateHistory,
  onNavigateSettings,
  onNavigateAbout,
  onBrandTap,
  variant = 'desktop',
  onExitSidebarMode,
  sourceFilter,
  sourcesCollapsed = false,
  onToggleSourcesCollapsed,
  onOpenSupport,
}: Props) {
  const isHomeActive = activeTab === 'today' && !settingsRouteName
  const isBooksActive = activeTab === 'books' && !settingsRouteName
  const isLaterActive = settingsRouteName === 'later'
  const isHistoryActive = settingsRouteName === 'history'
  const isAboutBranch =
    settingsRouteName === 'about' ||
    settingsRouteName === 'changelog' ||
    settingsRouteName === 'licenses'
  const isSettingsActive =
    activeTab === 'me' ||
    (Boolean(settingsRouteName) &&
      settingsRouteName !== 'later' &&
      settingsRouteName !== 'history' &&
      !isAboutBranch)
  const isAboutActive = isAboutBranch

  const isDrawer = variant === 'drawer'
  const [themePop, setThemePop] = useState(false)
  const quickTheme = Boolean(onPickTheme && onPickScheme && scheme)
  const schemeLabel = THEME_SCHEMES.find((item) => item.id === (scheme ?? 'ink'))?.label ?? '墨问'

  return (
    <aside
      aria-label={isDrawer ? '导航侧边栏' : '桌面导航'}
      className={
        isDrawer
          ? 'flex w-[84vw] max-w-[320px] shrink-0 flex-col border-r border-haze bg-ink select-none h-full overflow-hidden'
          : 'editorial-desktop-sidebar hidden lg:flex w-64 xl:w-72 shrink-0 flex-col border-r border-haze bg-ink select-none h-full overflow-hidden'
      }
    >
      {/* 顶部品牌与题头 */}
      <div className="p-5 pb-3">
        <div className="flex items-center gap-3">
          <BrandLogo
            resolvedTheme={resolvedTheme}
            size={48}
            className="h-12 w-12 shrink-0"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              {onBrandTap ? (
                <button
                  type="button"
                  onClick={onBrandTap}
                  className="font-display text-[21px] font-medium tracking-wide text-paper"
                >
                  有所闻
                </button>
              ) : (
                <span className="font-display text-[21px] font-medium tracking-wide text-paper">
                  有所闻
                </span>
              )}
              <span className="font-mono text-[9px] tracking-[0.14em] text-cinnabar-fg font-semibold">
                NEWSNOOK
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[10px] tracking-[0.12em] text-paper-faint">
              {chineseDate()} · 案头静读
            </p>
          </div>
        </div>
      </div>

      {/* 中间主导航与分类列表 */}
      <div className="scroll-hidden min-h-0 flex-1 overflow-y-auto px-3 py-2 space-y-5">
        {/* 核心主视图 */}
        <section>
          <div className="px-2 pb-1.5 font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
            阅读概览
          </div>
          <ul data-tour="desktop-navigation" className="space-y-0.5">
            <li>
              <button
                type="button"
                onClick={onNavigateHome}
                className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                  isHomeActive
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze'
                    : 'text-paper-muted hover:bg-ink-raised/50 hover:text-paper'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Newspaper
                    size={16}
                    strokeWidth={isHomeActive ? 2 : 1.6}
                    className={isHomeActive ? 'text-cinnabar-fg' : 'text-paper-faint group-hover:text-paper-muted'}
                  />
                  <span className="text-[13.5px] tracking-wide">速闻</span>
                </div>
                {isHomeActive && (
                  <span className="h-1.5 w-1.5 rounded-full bg-cinnabar" aria-hidden />
                )}
              </button>
            </li>

            {presetSwitcher && (
              <li>
                {isDrawer && drawerScenesEntry ? drawerScenesEntry : <PresetSwitcher variant="sidebar" {...presetSwitcher} />}
              </li>
            )}

            <li>
              <button
                type="button"
                onClick={onNavigateBooks}
                aria-current={isBooksActive ? 'page' : undefined}
                className={`group flex min-h-11 w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                  isBooksActive
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze'
                    : 'text-paper-muted hover:bg-ink-raised/50 hover:text-paper'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <BookOpen size={16} strokeWidth={isBooksActive ? 2 : 1.6} className={isBooksActive ? 'text-cinnabar-fg' : 'text-paper-faint'} />
                  <span className="text-[13.5px] tracking-wide">书架</span>
                </span>
                {isBooksActive && <span className="h-1.5 w-1.5 rounded-full bg-cinnabar" aria-hidden />}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={onNavigateLater}
                className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                  isLaterActive
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze'
                    : 'text-paper-muted hover:bg-ink-raised/50 hover:text-paper'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Bookmark
                    size={16}
                    strokeWidth={isLaterActive ? 2 : 1.6}
                    className={isLaterActive ? 'text-cinnabar-fg' : 'text-paper-faint group-hover:text-paper-muted'}
                  />
                  <span className="text-[13.5px] tracking-wide">稍后读</span>
                </div>
                {laterCount > 0 && (
                  <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-cinnabar px-1.5 font-mono text-[9.5px] font-semibold text-white">
                    {laterCount > 99 ? '99+' : laterCount}
                  </span>
                )}
              </button>
            </li>

            <li>
              <button
                type="button"
                onClick={onNavigateHistory}
                className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                  isHistoryActive
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze'
                    : 'text-paper-muted hover:bg-ink-raised/50 hover:text-paper'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <History
                    size={16}
                    strokeWidth={isHistoryActive ? 2 : 1.6}
                    className={isHistoryActive ? 'text-cinnabar-fg' : 'text-paper-faint group-hover:text-paper-muted'}
                  />
                  <span className="text-[13.5px] tracking-wide">最近阅读</span>
                </div>
                {historyCount > 0 && (
                  <span className="font-mono text-[10px] text-paper-faint">
                    {historyCount} 篇
                  </span>
                )}
              </button>
            </li>

            <li>
              <button
                type="button"
                onClick={onNavigateSettings}
                className={`group flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                  isSettingsActive
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze'
                    : 'text-paper-muted hover:bg-ink-raised/50 hover:text-paper'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Settings
                    size={16}
                    strokeWidth={isSettingsActive ? 2 : 1.6}
                    className={isSettingsActive ? 'text-cinnabar-fg' : 'text-paper-faint group-hover:text-paper-muted'}
                  />
                  <span className="text-[13.5px] tracking-wide">偏好与设置</span>
                </div>
                {hasUpdate && (
                  <span className="flex h-4 items-center justify-center rounded-full bg-cinnabar px-1.5 font-mono text-[9px] font-semibold text-white shadow-xs">
                    NEW
                  </span>
                )}
              </button>
            </li>
          </ul>
        </section>

        {/* 频道分类专区 */}
        <section>
          <div className="flex items-center justify-between px-2 pb-1.5">
            <span className="font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
              频道分类
            </span>
            <span className="font-mono text-[9px] text-paper-faint">
              {categories.length} 个
            </span>
          </div>

          <div className="space-y-0.5">
            {categories.map((category) => {
              const isCategoryActive = isHomeActive && category.id === activeCategoryId
              return (
                <button
                  key={category.id}
                  type="button"
                  data-tour={isCategoryActive ? 'desktop-category-rail' : undefined}
                  onClick={() => onCategoryChange(category.id)}
                  className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                    isCategoryActive
                      ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze/90'
                      : 'text-paper-muted/90 hover:bg-ink-raised/40 hover:text-paper'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 transition-colors duration-200 ${
                        isCategoryActive
                          ? 'bg-cinnabar shadow-[0_0_6px_rgba(196,92,74,0.4)]'
                          : 'bg-transparent group-hover:bg-paper-faint/40'
                      }`}
                    />
                    <span className="truncate font-display text-[14.5px] tracking-wide">
                      {category.label || category.short}
                    </span>
                  </div>
                  {category.caption && (
                    <span className="truncate max-w-[80px] font-mono text-[9.5px] text-paper-faint text-right">
                      {category.short}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>

        {/* 信源筛选区：从属层级用更小字号 + 更深缩进表达；激活语法与分类一致 */}
        {isDrawer && sourceFilter && sourceFilter.sources.length > 1 && (
          <section>
            {onToggleSourcesCollapsed ? (
              <button
                type="button"
                onClick={onToggleSourcesCollapsed}
                aria-expanded={!sourcesCollapsed}
                className="flex w-full items-center justify-between rounded-lg px-2 pb-1.5 text-left transition-colors hover:bg-ink-raised/40"
              >
                <span className="font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
                  信源
                </span>
                <span className="flex items-center gap-1 font-mono text-[9px] text-paper-faint">
                  {sourceFilter.sources.length} 个
                  <ChevronDown
                    size={11}
                    strokeWidth={1.8}
                    aria-hidden
                    className={`transition-transform duration-200 ${sourcesCollapsed ? '-rotate-90' : ''}`}
                  />
                </span>
              </button>
            ) : (
              <div className="flex items-center justify-between px-2 pb-1.5">
                <span className="font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
                  信源
                </span>
                <span className="font-mono text-[9px] text-paper-faint">
                  {sourceFilter.sources.length} 个
                </span>
              </div>
            )}
            {!sourcesCollapsed && (
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => sourceFilter.onSelect(null)}
                className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left transition-all duration-200 ${
                  sourceFilter.selectedSourceId === null
                    ? 'bg-ink-raised text-paper font-medium shadow-xs border border-haze/90'
                    : 'text-paper-muted/80 hover:bg-ink-raised/40 hover:text-paper'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-200 ${
                      sourceFilter.selectedSourceId === null
                        ? 'bg-cinnabar shadow-[0_0_6px_rgba(196,92,74,0.4)]'
                        : 'bg-transparent group-hover:bg-paper-faint/40'
                    }`}
                    aria-hidden
                  />
                  <span className="truncate font-display text-[13px] tracking-wide">全部</span>
                </span>
                <span className="truncate max-w-[80px] text-right font-mono text-[9.5px] text-paper-faint">
                  {sourceFilter.sources.length}
                </span>
              </button>
              {/* 信源多时有界内滚：「全部」与区头留在窗外恒达，overscroll-contain 不抢外层手势 */}
              <div className="max-h-[40vh] space-y-0.5 overflow-y-auto overscroll-contain scroll-hidden">
                {sourceFilter.sources.map((source) => {
                  const isSourceActive = sourceFilter.selectedSourceId === source.id
                  return (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => sourceFilter.onSelect(source.id)}
                      className={`group relative flex w-full items-center rounded-xl border-transparent py-1.5 pl-5 pr-3 text-left transition-all duration-200 ${
                        isSourceActive
                          ? 'border-haze/90 bg-ink-raised text-paper font-medium shadow-xs'
                          : 'text-paper-muted/70 hover:bg-ink-raised/40 hover:text-paper'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`h-1 w-1 shrink-0 rounded-full transition-colors duration-200 ${
                            isSourceActive
                              ? 'bg-cinnabar'
                              : 'bg-transparent group-hover:bg-paper-faint/40'
                          }`}
                          aria-hidden
                        />
                        <span className="truncate text-[12.5px] tracking-wide">{source.name}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            )}
          </section>
        )}
      </div>

      {onExitSidebarMode && (
        <div className="shrink-0 px-3 pt-3">
          <button
            type="button"
            onClick={onExitSidebarMode}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-haze/70 bg-ink-raised/40 px-3 py-2 font-mono text-[11px] tracking-wide text-paper-muted transition-colors hover:border-cinnabar/40 hover:text-paper active:scale-[0.99]"
          >
            <PanelLeftClose size={13} strokeWidth={1.7} aria-hidden />
            退出侧边栏模式
          </button>
        </div>
      )}

      {/* 底部实用工具栏：相对定位承载向上展开的快速换肤面板 */}
      <div className="relative shrink-0 border-t border-haze/60 p-3">
        {themePop && onPickTheme && onPickScheme && scheme && (
          <ThemeQuickSwitch
            theme={theme}
            resolvedTheme={resolvedTheme}
            scheme={scheme}
            onPickTheme={onPickTheme}
            onPickScheme={onPickScheme}
            onClose={() => setThemePop(false)}
          />
        )}
        <div className="flex items-center justify-between gap-1">
          {/* 主题快速切换：底栏贴屏幕下缘，面板向上展开 */}
          <button
            type="button"
            onClick={quickTheme ? () => setThemePop((open) => !open) : onToggleTheme}
            aria-haspopup="menu"
            aria-expanded={themePop}
            aria-label={`当前主题：${schemeLabel} · ${resolvedTheme === 'dark' ? '夜读' : '昼读'}，点击快速切换`}
            className="group flex flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-ink-raised text-paper-muted hover:text-paper"
          >
            <Palette size={15} strokeWidth={1.7} className="text-cinnabar-fg" />
            <span className="truncate font-mono text-[11px] tracking-wide">
              {schemeLabel}·{resolvedTheme === 'dark' ? '墨' : '纸'}
            </span>
          </button>

          {/* 快捷打赏：朱砂 chip 在全中性工具行里标识「支持」动作 */}
          {onOpenSupport && (
            <button
              type="button"
              onClick={onOpenSupport}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-cinnabar/40 bg-cinnabar/10 px-2.5 py-1.5 font-mono text-[10.5px] text-cinnabar-fg transition-colors hover:bg-cinnabar/20 active:scale-[0.97]"
            >
              <Coffee size={12} strokeWidth={1.8} aria-hidden />
              打赏
            </button>
          )}

          {/* 关于有所闻 */}
          <button
            type="button"
            onClick={onNavigateAbout}
            aria-label="关于有所闻"
            className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
              isAboutActive
                ? 'bg-ink-raised text-cinnabar-fg border border-haze'
                : 'text-paper-faint hover:bg-ink-raised hover:text-paper'
            }`}
          >
            <Info size={15} strokeWidth={1.7} />
            {hasUpdate && (
              <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-cinnabar ring-2 ring-ink shadow-xs" />
            )}
          </button>
        </div>
      </div>
    </aside>
  )
})
