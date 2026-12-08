/**
 * NavDrawer 行为测试：导航面渲染、Android 返回键层消费、背景点击关闭、
 * 退出入口与分类切换的「先关抽屉再动作」语义。
 * 运行：npm run test:sidebar-mode
 */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import React, { act, useState } from 'react'
import { parseHTML } from 'linkedom'

registerHooks({
  load(url, context, next) {
    if (/\.css$/.test(url)) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const document = window.document
Object.assign(globalThis, {
  window,
  document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  React,
  IS_REACT_ACT_ENVIRONMENT: true,
})
const media = { matches: false, addEventListener() {}, removeEventListener() {} }
Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => media })
const memory = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
  },
})

const frames: Array<FrameRequestCallback> = []
Object.assign(globalThis, {
  requestAnimationFrame: (callback: FrameRequestCallback) => (frames.push(callback), frames.length),
  cancelAnimationFrame: () => {},
})

const { createRoot } = await import('react-dom/client')
const { NavDrawer } = await import('../src/components/NavDrawer')
const {
  clearHardwareBackLayersForTests,
  dismissTopHardwareBackLayer,
  hardwareBackLayerCount,
} = await import('../src/lib/hardwareBackStack')

const CATEGORIES = [
  { id: 'tech' as never, label: '科技', short: '科技', caption: '科技' },
  { id: 'finance' as never, label: '财经', short: '财经', caption: '财经' },
]

let closeCount = 0
let exitCount = 0
const categoryChanges: string[] = []
let setOpen: (open: boolean) => void = () => {}

function Harness() {
  const [open, stateSetOpen] = useState(true)
  setOpen = stateSetOpen
  return (
    <NavDrawer
      open={open}
      onClose={() => {
        closeCount += 1
        setOpen(false)
      }}
      onExitSidebarMode={() => {
        exitCount += 1
      }}
      categories={CATEGORIES as never}
      activeCategoryId={'tech' as never}
      onCategoryChange={(id: string) => categoryChanges.push(id)}
      activeTab="today"
      settingsRouteName={null}
      laterCount={2}
      historyCount={5}
      theme="system"
      resolvedTheme="dark"
      onToggleTheme={() => {}}
      onNavigateHome={() => {}}
      onNavigateLater={() => {}}
      onNavigateHistory={() => {}}
      onNavigateSettings={() => {}}
      onNavigateAbout={() => {}}
    />
  )
}

const root = createRoot(document.getElementById('root')!)
const drawerText = () => document.querySelector('[data-nav-drawer]')?.textContent ?? ''
const drawerButtons = () =>
  [...document.querySelectorAll('[data-nav-drawer] button')] as HTMLElement[]
const findButton = (label: string) =>
  drawerButtons().find((button) => (button.textContent ?? '').includes(label))
const waitExit = () => new Promise((resolve) => setTimeout(resolve, 300))

async function click(target: Element) {
  await act(async () => {
    target.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  await settleExit()
}

/** 关闭更新在 act 作用域末尾才落地，退场定时器随之而起；单独一个 act 等它完成卸载。 */
async function settleExit() {
  await act(async () => {
    await waitExit()
  })
}

try {
  clearHardwareBackLayersForTests()

  await act(async () => root.render(<Harness />))

  // 1. 导航面完整渲染（复用 DesktopSidebar 的导航模型）
  for (const label of ['速闻', '稍后读', '最近阅读', '偏好与设置', '退出侧边栏模式', '科技', '财经']) {
    assert.ok(drawerText().includes(label), `抽屉应渲染「${label}」`)
  }

  // 2. Android 返回键：被抽屉消费并关闭；关闭后返回键层摘除
  assert.equal(hardwareBackLayerCount(), 1, '抽屉打开时应注册返回键层')
  let consumed = false
  await act(async () => {
    consumed = dismissTopHardwareBackLayer()
  })
  await settleExit()
  assert.ok(consumed, '返回键应被抽屉消费')
  assert.equal(closeCount, 1, '返回键应触发关闭')
  assert.equal(hardwareBackLayerCount(), 0, '关闭后返回键层必须摘除')
  assert.equal(drawerText(), '', '关闭完成后抽屉应卸载')

  // 3. 点背景关闭
  await act(async () => setOpen(true))
  const backdrop = document.querySelector('[data-nav-drawer-backdrop]')
  assert.ok(backdrop, '抽屉应渲染背景遮罩')
  await click(backdrop)
  assert.equal(closeCount, 2, '点背景应触发关闭')
  assert.equal(drawerText(), '', '点背景后抽屉应卸载')

  // 4. 退出按钮：关闭侧边栏模式并关闭抽屉
  await act(async () => setOpen(true))
  const exit = findButton('退出侧边栏模式')
  assert.ok(exit, '抽屉应提供退出入口')
  await click(exit!)
  assert.equal(exitCount, 1, '退出按钮应调用 onExitSidebarMode')
  assert.equal(closeCount, 3, '退出时应同时关闭抽屉')
  assert.equal(drawerText(), '')

  // 5. 点分类：切换分类并关闭抽屉
  await act(async () => setOpen(true))
  const finance = findButton('财经')
  assert.ok(finance, '抽屉应渲染分类项')
  await click(finance!)
  assert.deepEqual(categoryChanges, ['finance'], '点分类应切换分类')
  assert.equal(closeCount, 4, '切换分类应同时关闭抽屉')

  console.log('sidebar-mode drawer: ok')
} finally {
  await act(async () => root.unmount())
  clearHardwareBackLayersForTests()
}