# 侧边栏模式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在移动端加入可切换的「侧边栏模式」：导航收进左侧抽屉，速闻页收起分类/信源/底部栏，列表铺满。

**Architecture:** 设备本地偏好 `sidebarMode`（跟随 `einkMode` 先例，不进云同步）。抽屉复用 `DesktopSidebar` 的导航模型（新增 `variant="drawer"`），壳组件 `NavDrawer` 负责背景、动画、返回键、滚动锁。`App.tsx` 计算断点门控后的 `sidebarChrome` 布尔，分发给 FeedScreen / TabBar / NavDrawer / AppearanceScreen。

**Tech Stack:** React 19 + TypeScript + Tailwind v4；测试 `scripts/*.test.ts(x)` + tsx；lint oxlint。

**Spec:** `docs/superpowers/specs/2026-12-08-sidebar-mode-design.md`

## Global Constraints

- `src/` 禁止 `console.*`（oxlint `no-console`）；调试用 `lib/logger.ts` 的 `log.*`。
- 用户可见文案中文、工具语气、无营销腔。
- 不新增生产依赖。
- chrome 断点一律 1024px（`lg`，与 `TabBar`/`DesktopSidebar` 的 CSS 一致）；**不要**复用 768px 的 `useIsDesktop`（内容布局用途）。
- `sidebarMode` 是设备本地设置：登记 `DEVICE_LOCAL_SETTING_FIELDS`，不改 `packages/contracts`。
- 复用既有组件约定：`ToggleSwitch`、`SettingsSection`/`SettingsShell`、`useHardwareBackLayer`、`lockBodyScroll`、`useReducedMotion`。
- 提交用仓库既有 conventional 风格（`feat(nav): ...`），直接在 beta 分支提交。
- `test:sync-projection` 前需 `npm run build:contracts`（package.json 已含）。

## Review Focus

- 旧 prefs / 旧备份没有 `sidebarMode` 字段 → 必须 normalize 成 `false`（标准模式），不得 undefined 透传。→ Task 1 测试钉住。
- 抽屉打开时按 Android 返回键 → 先关抽屉、退出应用不触发；关闭后返回键层必须摘除，不得留下吞键的空层。→ Task 2 测试钉住。
- 抽屉里点「稍后读/最近阅读/设置」→ 对应 settingsRoute 打开且抽屉关闭；点分类 → 切换且抽屉关闭。→ Task 2/4 的包装函数保证，Task 6 回归。
- 侧边栏模式下进入知乎/Linux.do 工作区或把窗口拉宽到 ≥1024px → 抽屉不得残留（关闭 effect 覆盖 `activeSiteId` 与断点两个维度）。→ Task 4 effect + Review 检查。
- 侧边栏模式下跑产品导览 → 指向已隐藏 `tab-bar`/`category-rail` 的步骤被 `isStepTargetVisible` 过滤，导览不卡死。→ Task 6 `test:product-tour` 回归。
- 云同步收到含/不含 `sidebarMode` 的远端记录 → 本地值原样保留（设备本地字段语义）。→ Task 1 扩展 `sync-projection.test.ts`。

---

### Task 1: prefs 与同步契约（`sidebarMode`）

**Files:**
- Modify: `src/sources/preferences/model.ts`（`Preferences` 接口 + `DEFAULT_PREFERENCES`，紧邻 `einkMode`）
- Modify: `src/sources/preferences/normalize.ts`（`einkMode` 归一化行旁）
- Modify: `src/sources/preferences/settings.ts`（`setEinkMode` 旁）
- Modify: `src/sources/preferences.ts`（barrel 导出，`setEinkMode` 行旁）
- Modify: `src/features/sync/projection.ts`（`DEVICE_LOCAL_SETTING_FIELDS` 及其注释）
- Modify: `scripts/sync-projection.test.ts`（设备本地字段循环 + 合并保留断言）
- Create: `scripts/sidebar-mode.test.ts`
- Modify: `package.json`（新增 `test:sidebar-mode`）

**Interfaces:**
- Consumes: 无（首任务）
- Produces: `Preferences.sidebarMode: boolean`；`setSidebarMode(prefs: Preferences, enabled: boolean): Preferences`（不变时返回同一引用）；`DEVICE_LOCAL_SETTING_FIELDS` 含 `'sidebarMode'`。后续任务全部依赖这些名字。

- [ ] **Step 1: 写失败测试 `scripts/sidebar-mode.test.ts`**

```ts
import assert from 'node:assert/strict'

import { DEVICE_LOCAL_SETTING_FIELDS } from '../src/features/sync/projection'
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  setSidebarMode,
} from '../src/sources/preferences'

assert.equal(DEFAULT_PREFERENCES.sidebarMode, false)

assert.equal(normalizePreferences({}).sidebarMode, false)
assert.equal(normalizePreferences({ sidebarMode: true }).sidebarMode, true)
assert.equal(normalizePreferences({ sidebarMode: 'yes' as unknown as boolean }).sidebarMode, false)

const on = setSidebarMode(DEFAULT_PREFERENCES, true)
assert.equal(on.sidebarMode, true)
assert.equal(on.theme, DEFAULT_PREFERENCES.theme)
assert.equal(setSidebarMode(on, true), on)
assert.equal(setSidebarMode(on, false).sidebarMode, false)

assert.ok(DEVICE_LOCAL_SETTING_FIELDS.includes('sidebarMode'))

console.log('sidebar-mode prefs: ok')
```

- [ ] **Step 2: 运行确认失败** — `npx tsx scripts/sidebar-mode.test.ts`，预期 `DEFAULT_PREFERENCES.sidebarMode` 为 undefined 断言失败。
- [ ] **Step 3: 实现 prefs 层**
  - `model.ts`：接口加 `sidebarMode: boolean`，注释说明「导航收进移动端侧边栏抽屉，速闻页收起分类/信源/底部栏；设备本地，桌面布局不受影响；默认 false」；`DEFAULT_PREFERENCES` 加 `sidebarMode: false`。
  - `normalize.ts`：`sidebarMode: typeof input.sidebarMode === 'boolean' ? input.sidebarMode : false`。
  - `settings.ts`：`setSidebarMode`，照 `setEinkMode` 的幂等写法。
  - `sources/preferences.ts` barrel：导出 `setSidebarMode`。
  - `projection.ts`：`DEVICE_LOCAL_SETTING_FIELDS` 追加 `'sidebarMode'`，注释补「侧边栏模式跟着设备形态走」。
- [ ] **Step 4: 运行确认通过** — `npx tsx scripts/sidebar-mode.test.ts` → `sidebar-mode prefs: ok`。
- [ ] **Step 5: 扩展 `scripts/sync-projection.test.ts`** — 设备本地字段循环 `['einkMode', 'wifiOnlyAutoLoadMedia', 'prestore']` 加入 `'sidebarMode'`；「远端合并保留设备本地值」用例的 `device.prefs` 加 `sidebarMode: true` 并断言 `merged.prefs.sidebarMode === true`。
- [ ] **Step 6: 运行同步回归** — `npm run test:sync-projection` → 全绿。
- [ ] **Step 7: `package.json` 加脚本** — `"test:sidebar-mode": "npx tsx scripts/sidebar-mode.test.ts"`（放在其它 `test:*` 附近）。
- [ ] **Step 8: 提交** — `git add` 上述文件；`feat(prefs): add device-local sidebarMode preference`

---

### Task 2: NavDrawer 组件 + DesktopSidebar drawer variant

**Files:**
- Modify: `src/components/DesktopSidebar.tsx`（Props 加 `variant`、`onExitSidebarMode`；根节点 className 与 aria-label 按 variant；底部工具栏上方条件渲染退出按钮）
- Create: `src/components/NavDrawer.tsx`
- Create: `scripts/sidebar-mode-drawer.test.tsx`
- Modify: `package.json`（`test:sidebar-mode` 串联抽屉测试）

**Interfaces:**
- Consumes: `DesktopSidebar` 现有 props（categories/activeCategoryId/onCategoryChange/activeTab/settingsRouteName/laterCount/historyCount/theme/resolvedTheme/onToggleTheme/hasUpdate/presetSwitcher/onNavigateHome/onNavigateLater/onNavigateHistory/onNavigateSettings/onNavigateAbout/onBrandTap）；`useHardwareBackLayer(active, handler)`；`lockBodyScroll()`；`useReducedMotion()`。
- Produces:
  - `DesktopSidebar` 新 props：`variant?: 'desktop' | 'drawer'`（默认 `'desktop'`，桌面行为零变化）、`onExitSidebarMode?: () => void`（提供时在底部工具栏上方渲染「退出侧边栏模式」）。
  - `NavDrawer`：`interface NavDrawerProps { open: boolean; onClose: () => void; onExitSidebarMode: () => void } & Omit<React.ComponentProps<typeof DesktopSidebar>, 'variant'>`。`open` 为 true 时挂载并播放入场；false 时播放退场后卸载。

- [ ] **Step 1: 写失败测试 `scripts/sidebar-mode-drawer.test.tsx`**

照 `scripts/product-tour-lazy.test.tsx` 的 harness（linkedom + `Object.assign(globalThis, …)` + matchMedia/localStorage/rAF mock + `react-dom/client` + `act`）。骨架：

```tsx
// mock: matchMedia(matches:false)（非 reduced motion）、localStorage、requestAnimationFrame
// categories: [{ id: 'tech', label: '科技', short: '科技', caption: '' }, …]
// 渲染 <NavDrawer open onClose={spyClose} onExitSidebarMode={spyExit} {...最小 props} presetSwitcher={undefined} />
// 断言：
//  1. 文档中存在 速闻 / 稍后读 / 最近阅读 / 偏好与设置 / 退出侧边栏模式 / 科技（分类项）
//  2. hardwareBackLayerCount() === 1；dismissTopHardwareBackLayer() 返回 true 且触发关闭
//  3. 点背景 → onClose 被调用
//  4. 点「退出侧边栏模式」→ onExitSidebarMode 被调用且关闭
// 退场动画在测试里用 rAF mock 立即执行；必要时 flush act 等卸载完成。
```

- [ ] **Step 2: 运行确认失败** — `node --import tsx scripts/sidebar-mode-drawer.test.tsx`，预期模块不存在。
- [ ] **Step 3: `DesktopSidebar` 加 variant**
  - Props：`variant?: 'desktop' | 'drawer'`、`onExitSidebarMode?: () => void`。
  - 根 `aside`：`variant === 'drawer'` 时 `flex w-[84vw] max-w-[320px] shrink-0 flex-col border-r border-haze bg-ink select-none h-full overflow-hidden`（去掉 `hidden lg:flex w-64 xl:w-72`）；`aria-label` drawer 用「导航侧边栏」。桌面默认分支保持现状逐字不变。
  - `onExitSidebarMode` 存在时，在底部工具栏 `border-t` 块**上方**渲染：全宽、`rounded-xl border border-haze/60`、`font-mono text-[11px] text-paper-muted`、`PanelLeftClose` 图标 + 「退出侧边栏模式」，hover 提亮、`active:scale-[0.99]`。
- [ ] **Step 4: 实现 `NavDrawer.tsx`**
  - 容器 `fixed inset-0 z-[70]`（高于 AppShell 安全区涂条 z-60）；背景遮罩变暗与现有浮层一致（参考 `ShareArticleSheet` 的处理；无现成 token 则 `bg-black/50`），点击关闭。
  - 面板容器 `absolute left-0 top-0 bottom-0`，`paddingTop: var(--sat)`、`paddingBottom: var(--sab)`，内含 `<DesktopSidebar variant="drawer" …>`。
  - 动画：入场 rAF 后加 `is-open` class，`transform: translateX(-100%)→0` + 遮罩 `opacity 0→1`，`220ms var(--ease-ink, cubic-bezier(0.22,1,0.36,1))`；关闭走 `closing` 态同样时长后卸载；`useReducedMotion()` 为 true 时跳过动画直接显隐。
  - `useHardwareBackLayer(open && !closing, () => { close(); return true })`；`open` 期间 Escape 关闭；`open` 期间 `lockBodyScroll()`（effect 清理）。
  - 焦点：打开时聚焦面板（`tabIndex={-1}` + ref）；关闭时还原 `document.activeElement`（打开前保存）。
  - 所有导航回调包装为「先 `onClose()` 再调原 handler」；`onExitSidebarMode` 包装为「先关再调」。
  - a11y：容器 `role="dialog" aria-modal="true" aria-label="导航侧边栏"`。
- [ ] **Step 5: 运行确认通过** — `node --import tsx scripts/sidebar-mode-drawer.test.tsx` 全绿。
- [ ] **Step 6: `package.json`** — `"test:sidebar-mode": "npx tsx scripts/sidebar-mode.test.ts && node --import tsx scripts/sidebar-mode-drawer.test.tsx"`。
- [ ] **Step 7: 提交** — `feat(nav): add mobile NavDrawer with DesktopSidebar drawer variant`

---

### Task 3: FeedScreen 侧边栏 chrome

**Files:**
- Modify: `src/screens/FeedScreen.tsx`（Props；header 品牌区；CategoryRail 块 ~L985；SourceFilterChips 块 ~L1003）

**Interfaces:**
- Consumes: 无新外部接口（`activeCategory` 已是组件内派生：`categories?.find(...)`）。
- Produces: FeedScreen 新 props `sidebarMode?: boolean`（**App 已完成断点门控**，组件直接消费）、`onOpenNavDrawer?: () => void`。

- [ ] **Step 1: 实现**
  - Props 加 `sidebarMode?: boolean`、`onOpenNavDrawer?: () => void`；组件内 `const sidebarChrome = sidebarMode === true`。
  - CategoryRail 块与 SourceFilterChips 块的渲染条件各追加 `&& !sidebarChrome`。
  - header 最左（返回按钮/品牌之前）：`sidebarChrome && !onBack && onOpenNavDrawer` 时渲染 ☰ 按钮——`Menu`（lucide-react）图标，样式对齐现有 header 图标按钮（`h-8 w-8 rounded-full border-transparent hover:border-haze/60 hover:bg-ink-raised/50 text-paper-muted` + `active:scale-95`），`aria-label="打开导航侧边栏"`，`onClick={onOpenNavDrawer}`。
  - 品牌栏口号 span：`sidebarChrome` 时改显当前分类名（`activeCategory?.label ?? activeCategory?.short ?? ''`），按钮 `aria-label` 相应为 `有所闻 · {分类名}，返回顶部`；非 sidebarChrome 逐字不变。聚焦信源视图（非 branded）标题区不动。
- [ ] **Step 2: 验证** — `npx tsc -b` 与 `npm run lint` 通过；`npm run test:eink-mode`、`npm run test:product-tour` 回归绿（导览步骤按可见性过滤，隐藏目标不应报错）。FeedScreen 无渲染测试先例（仓库 UI 测试以纯函数断言为主），本任务以类型 + lint + 回归兜底，视觉走查留给 Task 6。
- [ ] **Step 3: 提交** — `feat(feed): collapse chrome and add nav trigger in sidebar mode`

---

### Task 4: App 接线（断点门控、TabBar、抽屉渲染）

**Files:**
- Modify: `src/hooks/useMediaQuery.ts`（新增 `useIsWide`）
- Modify: `src/App.tsx`（imports、状态、DesktopSidebar/NavDrawer 共享 props、TabBar 条件、FeedScreen 两处传参、关闭 effect）

**Interfaces:**
- Consumes: `setSidebarMode`（Task 1）、`NavDrawer`（Task 2）、FeedScreen 新 props（Task 3）。
- Produces: `useIsWide(): boolean`（`(min-width: 1024px)`，注释注明对应 chrome 的 `lg` 断点）；App 内 `sidebarChrome = Boolean(prefs.sidebarMode) && !isWide`；`navDrawerOpen` 状态。

- [ ] **Step 1: `useIsWide`** — `useMediaQuery.ts` 新增 `export function useIsWide(): boolean { return useMediaQuery('(min-width: 1024px)') }`，注释说明与 `lg` chrome 断点对齐、勿与 768px `useIsDesktop` 混用。
- [ ] **Step 2: App 接线**
  - `const isWide = useIsWide()`；`const sidebarChrome = Boolean(prefs.sidebarMode) && !isWide`；`const [navDrawerOpen, setNavDrawerOpen] = useState(false)`。
  - 关闭 effect：`useEffect(() => { if (!sidebarChrome || activeSiteId) setNavDrawerOpen(false) }, [sidebarChrome, activeSiteId])`。
  - 把现在内联给 `DesktopSidebar` 的那组 props（categories/activeCategoryId/onCategoryChange 包装/activeTab/settingsRouteName/laterCount/historyCount/theme/resolvedTheme/onToggleTheme/hasUpdate/presetSwitcher/onNavigate* 五个/onBrandTap）提取为 `navProps` 对象，`DesktopSidebar` 与 `NavDrawer` 共用。
  - TabBar 渲染条件追加 `&& !(sidebarChrome && tab === 'today')`（「我的」tab 保留底栏）。
  - 两处 `<FeedScreen>` 传 `sidebarMode={sidebarChrome}`；品牌首页那处另传 `onOpenNavDrawer={() => setNavDrawerOpen(true)}`。
  - 在 `<DlnaCastBanner />` 附近渲染：`{!activeSiteId && sidebarChrome && <NavDrawer open={navDrawerOpen} onClose={() => setNavDrawerOpen(false)} onExitSidebarMode={() => { setNavDrawerOpen(false); update((prev) => setSidebarMode(prev, false)) }} {...navProps} />}`。
- [ ] **Step 3: 验证** — `npx tsc -b`、`npm run lint` 通过；`npm run test:sidebar-mode`、`npm run test:sync-projection` 回归绿。
- [ ] **Step 4: 提交** — `feat(app): wire sidebar mode chrome, tab gating and nav drawer`

---

### Task 5: 外观页开关

**Files:**
- Modify: `src/screens/settings/AppearanceScreen.tsx`（Props；「首页布局」与「墨水屏」分区之间新增分区）
- Modify: `src/App.tsx`（`AppearanceScreen` 传参处 ~L1530）

**Interfaces:**
- Consumes: `setSidebarMode`（Task 1）、`ToggleSwitch`、`SettingsSection`。
- Produces: AppearanceScreen 新 props `sidebarMode: boolean`、`onSidebarModeChange: (enabled: boolean) => void`。

- [ ] **Step 1: AppearanceScreen** — 新增分区，结构逐字镜像「墨水屏」分区（`SettingsSection` + 卡片 + `ToggleSwitch`）：
  - 分区标题：`侧边栏`；卡片标题：`侧边栏模式`。
  - 描述文案：`导航收进左上角侧边栏，分类、信源与底部标签栏收起，新闻列表铺满屏幕。分类也可左右滑动切换。桌面布局不受影响。`
- [ ] **Step 2: App 传参** — `sidebarMode={Boolean(prefs.sidebarMode)}`、`onSidebarModeChange={(enabled) => update((prev) => setSidebarMode(prev, enabled))}`。
- [ ] **Step 3: 验证** — `npx tsc -b`、`npm run lint` 通过。
- [ ] **Step 4: 提交** — `feat(appearance): add sidebar mode toggle`

---

### Task 6: 文档与全量回归

**Files:**
- Modify: `docs/user-guide.md`（外观/设置相关小节，grep「墨水屏」定位）
- Modify: `AGENTS.md`（「按任务找入口」表增一行）

**Interfaces:**
- Consumes: 前五个任务的全部产物。
- Produces: 无代码接口。

- [ ] **Step 1: user-guide** — 增补「侧边栏模式」小节：是什么、怎么开（设置→外观）、开了之后怎么导航（☰ 抽屉、滑动切分类、退出方式）、仅移动端生效。语气与现有手册一致。
- [ ] **Step 2: AGENTS.md** — 入口表增一行，如：`| 侧边栏模式（移动导航抽屉） | screens/settings/AppearanceScreen.tsx · components/NavDrawer.tsx · components/DesktopSidebar.tsx（variant 复用） |`。保持简短。
- [ ] **Step 3: 全量回归** — 依次：`npm run lint`；`npx tsc -b`；`npm run test:sidebar-mode`；`npm run test:sync-projection`；`npm run test:cloud-sync-runtime`；`npm run test:eink-mode`；`npm run test:product-tour`；`npm run test:config-backup`。全部绿。
- [ ] **Step 4: 提交** — `docs: document sidebar mode`

---

## 完成后人工走查清单（无自动化兜底的部分）

- 小屏真机/模拟器：开侧边栏模式 → 列表是否铺满、☰ 是否可达、抽屉动画与遮罩观感、返回键先关抽屉、「我的」tab 底栏保留、知乎工作区无抽屉残留。
- 旧备份导入（无 `sidebarMode` 字段）→ 标准模式。
- 产品导览在侧边栏模式下启动不卡死。