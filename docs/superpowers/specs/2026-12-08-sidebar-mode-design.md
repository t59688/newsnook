# 侧边栏模式（移动端侧边栏导航 + 列表沉浸）设计

日期：2026-12-08 · 状态：已确认（hylf）· 分支：beta

## 背景与动机

Beta 用户反馈：小屏手机上，速闻页顶部三行（品牌栏 / 分类栏 `CategoryRail` / 信源栏 `SourceFilterChips`）加底部 `TabBar` 合计占用约 190–220px 垂直空间，列表区域被挤压；用户希望有一个「沉浸式开关」。经与用户确认语义：收起上下 chrome、让新闻列表铺满。

空间账（移动端，估算）：品牌栏 ~48px + 分类栏 ~34px + 信源栏 ~38px + TabBar 56px+安全区 ≈ 190–220px；640px 高的小屏上约占 30%。

## 目标

- 一个可切换的界面模式：**标准模式**（默认，现状不变）/ **侧边栏模式**（导航收进左侧抽屉 + 收起 chrome + 列表铺满）。
- 侧边栏模式下导航完整可达：速闻 / 稍后读 / 最近阅读 / 我的 / 偏好与设置 / 关于 / 分类切换。
- 设备本地设置，跟随 `einkMode` 先例：登记 `DEVICE_LOCAL_SETTING_FIELDS`，不进云同步投影。
- 仅移动端布局（< `lg` 1024px 断点）生效；桌面端保持现有 `DesktopSidebar`。

## 非目标

- 不做中间档「精简模式」（保留 TabBar、只收顶部两行）；设置值未来可扩展第三档，现在不堆。
- 侧边栏模式不提供信源筛选入口（`SourceFilterChips` 收起即失去；接受该损失，需要筛选时切回标准模式）。不为它往抽屉里加「信源」区。
- 知乎 / Linux.do 工作区、阅读器、设置栈内部不受影响。
- 不改产品导览（步骤按 `isStepTargetVisible` 自动过滤，目标隐藏即跳过）；不改墨水屏（正交叠加）。

## 反目标

- 抽屉不做第二个设置页：只放导航 + 分类 + 退出入口，保持「工具不是平台」。
- 不引入新全局状态库 / 路由；抽屉开关是 `App.tsx` 局部 `useState`。

## 已考虑的方案

| 方案 | 摘要 | 结论 |
|---|---|---|
| A 全沉浸 + 长按品牌条 | 改动最小，但「我的」可发现性差 | 否决 |
| B 只收顶部两行 | 零导航改造，但只省 ~72px，只回应一半诉求 | 否决（留作未来第三档参考） |
| C 滚动自动隐藏 | 与下拉刷新手势冲突、状态不可预测；用户要的是「开关」 | 否决 |
| **D 全沉浸 + 汉堡抽屉** | ☰ 可发现性最高；复用 `DesktopSidebar` 导航模型（props 已在 `App.tsx` 接线）；一次解决「我的入口 / 分类切换 / 退出沉浸」三个问题 | **采纳** |

决策记录（hylf，2026-12-08）：按 D 实施，并框定为「模式切换」——在「侧边栏模式」与「当前模式」之间切换。命名「侧边栏模式」、只做两种模式、仅移动端生效，三点按推荐锁定。

## 交互设计

### 开关入口

设置 → 外观 → 新增「侧边栏」分区，`ToggleSwitch` 卡片（与「墨水屏模式」同构，置于「首页布局」与「墨水屏」之间）。

文案（用户可见，中文、工具语气）：

- 卡片标题：侧边栏模式
- 描述：导航收进左上角侧边栏，分类、信源与底部标签栏收起，新闻列表铺满屏幕。分类也可左右滑动切换。桌面布局不受影响。

### 侧边栏模式生效时（移动端布局）

- 隐藏：`CategoryRail`、`SourceFilterChips`、底部 `TabBar`。
- `TabBar` 仅在速闻 tab 隐藏；「我的」tab 保留底部栏作为锚点（从「我的」点回速闻时再次收起）。
- 品牌栏左侧新增 ☰ 按钮（仅品牌首页，即无 `onBack` 时显示；聚焦信源视图不显示，以返回键为锚点），点击打开抽屉。
- 品牌栏显示当前分类名（替换口号「更大的世界，更好的判断」），保持方位感。
- 聚焦信源视图同样隐藏分类栏与信源栏（chrome 一致化）。
- 下拉刷新、双击速闻刷新、左右滑动切换分类等既有手势不变。

### 抽屉（NavDrawer）

- 内容复用 `DesktopSidebar`（新增 `variant="drawer"`）：品牌头 / 阅读概览（速闻、预设、稍后读、最近阅读、偏好与设置）/ 频道分类 / 底部工具栏（主题切换 + 关于）。
- drawer variant 底部工具栏追加「退出侧边栏模式」入口（仅 drawer variant 显示）。
- 关闭路径：点背景、Esc、Android 返回键（`useHardwareBackLayer`，LIFO 优先于其他层）、退出按钮。
- 打开时 `lockBodyScroll` 锁背景滚动；滑入动画尊重 `useReducedMotion`。
- 点任一导航项 → 导航 + 关抽屉；点分类 → 切换分类 + 关抽屉。
- z-index 高于 AppShell 安全区涂条（z-60），用 z-[70]。

## 数据与契约

- `Preferences.sidebarMode: boolean`，默认 `false`；`normalize.ts` 按 `einkMode` 模式处理（非 boolean 一律 false）。
- `setSidebarMode(prefs, enabled)` setter（`settings.ts`），经 `sources/preferences.ts` barrel 导出。
- `DEVICE_LOCAL_SETTING_FIELDS` 追加 `'sidebarMode'`：投影排除、远端合并保留本地值。
- 存储键形状不变：prefs 为单一对象，缺字段走 normalize 默认——旧备份导入、旧版本回读均兼容，无迁移。

## 测试

- 新增 `scripts/sidebar-mode.test.ts`：默认值 / normalize / setter 幂等 / `DEVICE_LOCAL_SETTING_FIELDS` 含 `sidebarMode`。
- `scripts/sync-projection.test.ts`：设备本地字段循环与合并保留断言补 `sidebarMode`。
- 新增 NavDrawer 行为测试（linkedom + react-dom/client + act，仿 `product-tour-lazy.test.tsx`）：渲染导航项、点背景关闭、返回键层注册与消费。
- `package.json` 增加 `test:sidebar-mode`。

## 文档

- `docs/user-guide.md` 增补侧边栏模式小节。
- `AGENTS.md` 入口表增一行（侧边栏模式 → AppearanceScreen · NavDrawer · DesktopSidebar）。

## 风险与兼容性

- 旧版本读新 prefs：normalize 默认 false，无破坏。
- 新版本读旧 prefs / 备份：`sidebarMode` 缺失 → false（标准模式）。
- 云同步：设备本地字段，不进投影、不改协议；`packages/contracts` 无需变更（待确认 setting 实体是否按字段白名单——实现时核对）。
- 产品导览：目标隐藏的步骤自动过滤，无需改动（跑 `test:product-tour` 回归）。
- 768px 与 1024px 断点差异：chrome 逻辑必须用 1024px（`lg`），与 `TabBar`/`DesktopSidebar` 的 CSS 断点一致；新增 `useIsWide` hook，不复用 768px 的 `useIsDesktop`（那是内容布局用途）。

## 增补（2026-12-08）：模式内恢复单源筛选与显式刷新（R1 + S2）

首版上线后 hylf 指出侧边栏模式悬空了两个交互：二级信源栏（点选只看单个信源）与双击速闻刷新（手势挂在底栏按钮上，底栏已隐藏）。确认补法：

- **R1**：侧边栏模式下移动端顶栏补显刷新按钮（`isBrandedHome && !sidebarChrome` 条件），恢复显式刷新入口；下拉刷新保留。
- **S2**：抽屉「频道分类」下方新增「信源」区，仅 `variant="drawer"` 消费（桌面已有顶栏信源栏，不重复）；分类下仅一个信源时不显示（单选无选择意义）。「全部 N」+ 各信源，点按 = 筛选并关抽屉，点「全部」= 清除筛选；选中态复用分类的高亮语法（浮起底 + 描边 + 朱砂点，点更小）。
- **状态可见性**：单源筛选生效时，顶栏品牌区改显信源名（否则分类名），「为什么只看到这些」一眼可见。
- 交互心理学：信源区位置固定（可学习）；字号更小 + 缩进更深表达从属层级；直接操纵、无确认步；管理操作（改名/删除/移动）不进抽屉，避免发胀。
- **有界内滚**：信源列表自身 `max-h-[40vh] overflow-y-auto overscroll-contain`——信源多时抽屉总高封顶，「全部」与区头留在滚动窗外恒达；信源少时无滚动条、观感不变。分类为主导航，不套用嵌套滚动。
- **可折叠**：点「信源」区头折叠/展开（chevron 旋转 + `aria-expanded`），默认展开；折叠态存设备本地偏好 `sourceSectionCollapsed`（不进云同步），跨会话记住；点区头不关抽屉（折叠是抽屉内操作）。
- **完全切换（增补，hylf 反馈）**：侧边栏模式下底部标签栏在**所有页面**收起（含「我的」页与设置栈；原先「我的」页保留底栏当锚点的决策作废）。MeScreen 与 SettingsShell 经 `NavDrawerOpenContext`（标准模式 / 桌面下值为 null，不渲染触发点）在顶栏左上加 ☰ 打开抽屉；硬件返回键在「我的」tab 仍回速闻（既有返回键链路）。
