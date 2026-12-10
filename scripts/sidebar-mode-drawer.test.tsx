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
// linkedom dispatches focus but does not implement Document.activeElement.
let focusedElement:Element|null=null
const nativeFocus=window.HTMLElement.prototype.focus
window.HTMLElement.prototype.focus=function(){focusedElement=this;nativeFocus.call(this)}
Object.defineProperty(document,'activeElement',{get:()=>focusedElement?.isConnected?focusedElement:document.body})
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
const sourceSelects: (string | null)[] = []
const SOURCE_FILTER = {
  sources: [
    { id: 's1' as never, name: '机器之心' },
    { id: 's2' as never, name: '量子位' },
  ],
  selectedSourceId: null as string | null,
  onSelect: (id: string | null) => sourceSelects.push(id),
}
let setOpen: (open: boolean) => void = () => {}

const scenePicks: string[] = []
let cmsMode=false
let sceneManaged = 0
let cmsSitesModel: { id: string; name: string }[] = [{ id: 'cms', name: 'CMS' }]
let withAddCms = false
let addedCms = 0
let toggleCount = 0
let supportCount = 0

function Harness() {
  const [open, stateSetOpen] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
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
      presetSwitcher={{activeName:'Current scene',items:[
        {id:'first',name:'Current scene',active:true,builtin:true},
        {id:'next',name:'Second scene',active:false,builtin:true},
        {id:'long',name:'An unusually long custom scene used to test drawer navigation',active:false},
      ],cmsActive:cmsMode,activeCmsId:'cms',cmsSites:cmsSitesModel,onRenamePreset:()=>{},onSelect:id=>{cmsMode=false;scenePicks.push(id)},onManage:()=>{sceneManaged++},onAddCms:withAddCms?()=>{addedCms++}:undefined}}
      sourceFilter={SOURCE_FILTER}
      sourcesCollapsed={collapsed}
      onToggleSourcesCollapsed={() => {
        toggleCount += 1
        setCollapsed((value) => !value)
      }}
      onOpenSupport={() => {
        supportCount += 1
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

  // 6. 信源筛选区：「全部」+ 各信源；点信源 = 筛选并关闭
  await act(async () => setOpen(true))
  assert.ok(drawerText().includes('信源'), '抽屉应渲染信源区')
  const machine = findButton('机器之心')
  assert.ok(machine, '信源区应列出各信源')
  await click(machine!)
  assert.deepEqual(sourceSelects, ['s1'], '点信源应筛选到该信源')
  assert.equal(closeCount, 5, '点信源应同时关闭抽屉')

  // 7. 点「全部」= 清除筛选并关闭
  await act(async () => setOpen(true))
  const allButton = findButton('全部')
  assert.ok(allButton, '信源区应提供「全部」入口')
  await click(allButton!)
  assert.deepEqual(sourceSelects, ['s1', null], '点「全部」应清除筛选')
  assert.equal(closeCount, 6)

  // 8. 信源区门控：桌面变体不显示；drawer 变体单信源不显示；drawer 多变体显示
  const { DesktopSidebar } = await import('../src/components/DesktopSidebar')
  const mount = document.createElement('div')
  document.body.appendChild(mount)
  const sideRoot = createRoot(mount)
  const sideBase = {
    categories: CATEGORIES as never,
    activeCategoryId: 'tech' as never,
    onCategoryChange: () => {},
    activeTab: 'today' as never,
    settingsRouteName: null,
    laterCount: 0,
    historyCount: 0,
    theme: 'system' as never,
    resolvedTheme: 'dark' as never,
    onToggleTheme: () => {},
    onNavigateHome: () => {},
    onNavigateLater: () => {},
    onNavigateHistory: () => {},
    onNavigateSettings: () => {},
    onNavigateAbout: () => {},
  }
  await act(async () =>
    sideRoot.render(
      React.createElement(DesktopSidebar, { ...sideBase, variant: 'desktop', sourceFilter: SOURCE_FILTER }),
    ),
  )
  assert.ok(!(mount.textContent ?? '').includes('信源'), '桌面侧栏不显示信源区')
  assert.ok(!(mount.textContent ?? '').includes('打赏'), '未传 onOpenSupport 时不渲染打赏 chip')
  await act(async () =>
    sideRoot.render(
      React.createElement(DesktopSidebar, {
        ...sideBase,
        variant: 'drawer',
        sourceFilter: { ...SOURCE_FILTER, sources: SOURCE_FILTER.sources.slice(0, 1) },
      }),
    ),
  )
  assert.ok(!(mount.textContent ?? '').includes('信源'), '仅一个信源时不显示信源区')
  await act(async () =>
    sideRoot.render(React.createElement(DesktopSidebar, { ...sideBase, variant: 'drawer', sourceFilter: SOURCE_FILTER })),
  )
  assert.ok((mount.textContent ?? '').includes('信源'), 'drawer 变体应显示信源区')
  await act(async () => sideRoot.unmount())
  mount.remove()

  // 9. 可折叠：点区头触发折叠/展开且不关抽屉；折叠后隐藏信源主体、区头保留
  await act(async () => setOpen(true))
  const sourceHeader = findButton('信源')
  assert.ok(sourceHeader, '信源区头应为可点击的折叠开关')
  await act(async () => {
    sourceHeader.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  assert.equal(toggleCount, 1, '点区头应触发折叠开关')
  assert.equal(closeCount, 6, '折叠开关不应关闭抽屉')
  assert.ok(drawerText().includes('信源'), '折叠后区头仍应可见')
  assert.ok(!drawerText().includes('机器之心'), '折叠后应隐藏信源主体')
  await act(async () => {
    sourceHeader.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  assert.equal(toggleCount, 2)
  assert.ok(drawerText().includes('机器之心'), '再点区头应重新展开')

  // 10. 快捷打赏 chip：点按 → 关抽屉并触发 onOpenSupport（与抽屉其他动作同语义）
  await act(async () => setOpen(true))
  const tipChip = findButton('打赏')
  assert.ok(tipChip, '抽屉底部工具条应提供快捷打赏入口')
  await click(tipChip!)
  assert.equal(supportCount, 1, '打赏 chip 应触发 onOpenSupport')
  assert.equal(closeCount, 7, '打赏 chip 应同时关闭抽屉')

  // Same drawer, no nested sheet. Back pops the chooser, not the underlying navigation.
  await act(async () => setOpen(true))
  const trigger=()=>document.querySelector<HTMLButtonElement>('[data-scene-trigger]')!
  assert.equal(document.querySelectorAll('.drawer-scenes-quick button').length,0,'入口卡片不再渲染快捷切换 chip')
  await act(async () => setOpen(true));await click(trigger())
  assert.equal(document.querySelectorAll('[role=dialog][aria-modal=true]').length,1)
  assert.ok(document.querySelector('[data-drawer-scenes]'));assert.equal(document.querySelector('.preset-switcher-sheet'),null)
  await click(document.querySelector<HTMLButtonElement>('[data-drawer-scenes] [aria-current=true]')!)
  assert.deepEqual(scenePicks,[]); assert.equal(closeCount,7)
  await click(document.querySelectorAll<HTMLButtonElement>('[data-drawer-scenes] .scene-choice')[1]!)
  assert.deepEqual(scenePicks,['next']); assert.equal(closeCount,8)
  await act(async () => setOpen(true));await click(trigger())
  await act(async()=>{assert.equal(dismissTopHardwareBackLayer(),true)})
  assert.equal(document.querySelector('[data-drawer-scenes]'),null);assert.equal(closeCount,8)
  await act(async()=>{assert.equal(dismissTopHardwareBackLayer(),true)});assert.equal(closeCount,9)
  await act(async () => setOpen(true));await click(trigger())
  assert.equal(document.querySelector('.scene-tools'),null,'侧边栏模式场景层不再渲染管理与工具区块')
  assert.equal(document.querySelectorAll('.scene-fine').length,0)
  await act(async()=>{dismissTopHardwareBackLayer()})
  await act(async () => setOpen(true));assert.equal(document.querySelector('[data-drawer-scenes]'),null)
  await click(trigger())
  const more=document.querySelector<HTMLButtonElement>('.scene-more')!
  await click(more);document.querySelector<HTMLInputElement>('.scene-inline-edit input')!.focus()
  await act(async()=>{assert.equal(dismissTopHardwareBackLayer(),true)})
  assert.ok(document.activeElement===more,"restore focus: "+document.activeElement?.tagName)
  await click(more);await click(document.querySelector<HTMLButtonElement>('.scene-inline-edit form button')!)
  assert.ok(document.activeElement===more,"restore focus: "+document.activeElement?.tagName)
  await act(async()=>{dismissTopHardwareBackLayer();})
  await act(async()=>{dismissTopHardwareBackLayer();})
  await act(async()=>setOpen(false));cmsMode=true;await act(async()=>setOpen(true));assert.equal(document.querySelectorAll('.drawer-scenes-quick button').length,0)
  await click(trigger());assert.equal(document.querySelectorAll('[data-drawer-scenes] [aria-current=true]').length,1)
  assert.match(document.querySelector('[data-drawer-scenes] [aria-current=true]')!.textContent!,/CMS/)
  await click(document.querySelector<HTMLButtonElement>('.scene-choice')!);assert.equal(scenePicks[scenePicks.length-1],'first')
  await act(async()=>setOpen(true));await click(trigger());assert.equal(document.querySelectorAll('[data-drawer-scenes] [aria-current=true]').length,1)

  // CMS 空态：盒装区不消失，邀请式空态提供第一个动作；盒头加号同走 onAddCms
  await act(async()=>setOpen(false))
  cmsSitesModel=[];withAddCms=true
  await act(async()=>setOpen(true));await click(trigger())
  const cmsBox=document.querySelector('[data-drawer-scenes] .scene-box')
  assert.ok(cmsBox,'CMS 为空时盒装区仍应存在（邀请式空态）')
  assert.match(cmsBox!.textContent??'',/还没有 CMS 站点/)
  const addBtn=Array.from(cmsBox!.querySelectorAll<HTMLButtonElement>('button')).find(b=>(b.textContent??'').includes('添加 CMS 站点'))
  assert.ok(addBtn,'空态应提供第一个动作')
  await click(addBtn!)
  assert.equal(addedCms,1)

  console.log('sidebar-mode drawer: ok')
} finally {
  await act(async () => root.unmount())
  clearHardwareBackLayersForTests()
}