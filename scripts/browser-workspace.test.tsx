import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import postcss from 'postcss'
import { mock } from 'node:test'
import React, { act, useState } from 'react'
import { parseHTML } from 'linkedom'
import type { BrowserRecoverySession, BrowserState, BrowserTab } from '../src/features/browser/useBrowserSession'
import { installUserScript, saveUserScripts, type UserScript } from '../src/features/browser/scripts'
import type { MediaResourceDescriptor } from '../src/features/mediaSniffer/types'
import { VideoSessionManagerContext } from '../src/features/floatingVideo/context'
import { createVideoSessionManager } from '../src/features/floatingVideo/session'

// Node has no stylesheet loader. The dedicated launcher test exercises pending CSS;
// this suite covers the real workspace controls and native session after styles load.
const styleLoader = registerHooks({
  load(url, context, nextLoad) {
    const path = new URL(url).pathname
    if (path.endsWith('/features/browser/browser.css') || path.endsWith('/features/browser/agent/agent.css')) {
      return { format: 'module', shortCircuit: true, source: '' }
    }
    return nextLoad(url, context)
  },
})

const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
const document = window.document
Object.defineProperty(document, 'oninput', { configurable: true, value: null })
// LinkeDOM reports an empty type for <input>; browsers expose the default "text".
const inputType = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'type')!
Object.defineProperty(window.HTMLInputElement.prototype, 'type', {
  configurable: true,
  get() { return inputType.get!.call(this) || 'text' },
  set(value: string) { inputType.set!.call(this, value) },
})
Object.assign(globalThis, {
  window, document, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver, React, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
  cancelAnimationFrame: clearTimeout, getComputedStyle: () => ({ getPropertyValue: () => '' }),
})
Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
const storage = new Map<string, string>()
let failedStorageKey: string | null = null
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (key === failedStorageKey) throw new Error('Storage unavailable')
    storage.set(key, String(value))
  },
  removeItem: (key: string) => storage.delete(key),
} })
const HISTORY = 'newsnook:browser:history:v1'
const MARKS = 'newsnook:browser:bookmarks:v1'
const PRIVATE_MARKS = 'newsnook:browser:private-bookmarks:v1'
const SHORTCUTS = 'newsnook:browser:shortcuts:v1'
const listeners = new Map<string, (event: any) => void>()
const blank = (): BrowserState => ({ url: null, back: false, forward: false, desktop: false, error: null })
let current = blank()
let tabList: (BrowserTab & { desktop?: boolean })[] = []
let nativeGeneration = 0
let nextTabId = 1
let exits = 0
let fixture = 0
type Bounds = { top: number; bottom: number; visible: boolean; animateReveal?: boolean; capturePreviewOnHide?: boolean }
type OpenCall = Bounds & { url: string; embedded: boolean; recoverySession?: BrowserRecoverySession; scripts: unknown[]; palette: Record<string, string> }
const openCalls: OpenCall[] = []
let stateReads = 0, tabReads = 0
const bounds: Bounds[] = []
let boundsGate: ReturnType<typeof deferred> | null = null
const commands: { action: string; url?: string }[] = []
let closeCalls = 0
const appliedSettings: Record<string, unknown>[] = []
const scriptUpdates: UserScript[][] = []
const bridgeOrder: string[] = []
let failScriptUpdate = false
let privateLaunches = 0
const findCalls: string[] = []
const clearedSites: string[] = []
let scanGate: ReturnType<typeof deferred> | null = null
let settingsGate: ReturnType<typeof deferred> | null = null
let copyGate: Promise<void> | null = null
let clipboardSystemFeedback = false
let clipboardWritesDenied = false
let shareGate: Promise<void> | null = null
const copiedUrls: {url: string; sensitive: boolean}[] = []
const sharedUrls: string[] = []
const imageCancels: unknown[] = []

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
let nextOpen: ReturnType<typeof deferred> | null = null
let nextNavigation: ReturnType<typeof deferred> | null = null
let nextTabChange: ReturnType<typeof deferred> | null = null
let nextRecoveryRead: ReturnType<typeof deferred> | null = null
let recoverySnapshot: BrowserRecoverySession | null = null
let recoveryReads = 0
const RECOVERY_ERROR = '网页进程已恢复，请重新加载此页'
const titleFor = (url: string) => url === 'about:blank' ? '主页' : new URL(url).hostname === 'linux.do' ? 'Linux.do' : new URL(url).hostname
const emitNavigation = (phase: string) => listeners.get('navigation')?.({ ...current, phase })
function createTab(url: string) {
  for (const tab of tabList) tab.active = false
  const tab: BrowserTab = { index: tabList.length, id: nextTabId++, title: titleFor(url), url, active: true, loading: false }
  tabList.push(tab)
  current = { ...blank(), url, tabId: tab.id, title: tab.title, loading: false, progress: 100 }
}
function changeUrl(url: string, loading = false) {
  const tab = tabList.find(item => item.id === current.tabId)
  assert.ok(tab, 'native adapter requires an open tab')
  const back = current.url !== 'about:blank' && current.url !== url
  tab.url = url
  tab.title = titleFor(url)
  tab.loading = loading
  current = { ...current, url, title: tab.title, back, loading, progress: loading ? 10 : 100, error: null }
  emitNavigation(loading ? 'start' : 'end')
}

// Only the native bridge and video decoder are substituted. Browser controls, state and persistence remain real.
const native = {
  addListener: async (name: string, callback: (event: any) => void) => {
    listeners.set(name, callback)
    return { remove: async () => { if (listeners.get(name) === callback) listeners.delete(name) } }
  },
  takeRecoverySession: async () => {
    recoveryReads++
    const session = recoverySnapshot
    recoverySnapshot = null
    const gate = nextRecoveryRead
    nextRecoveryRead = null
    if (gate) await gate.promise
    return { session }
  },
  open: async (args: OpenCall) => {
    openCalls.push({ ...args })
    const generation = nativeGeneration
    if (args.recoverySession) {
      tabList = args.recoverySession.tabs.map((tab, index) => ({ ...tab, index, id: nextTabId++,
        active: index === args.recoverySession!.activeIndex, loading: false, error: RECOVERY_ERROR }))
      const active = tabList[args.recoverySession.activeIndex]
      current = { ...blank(), url: active.url, title: active.title, desktop: active.desktop ?? false,
        tabId: active.id, loading: false, progress: 0, error: RECOVERY_ERROR }
      emitNavigation('state')
    } else {
      createTab(args.url)
      current = { ...current, loading: true }
      emitNavigation('start')
    }
    const gate = nextOpen
    nextOpen = null
    if (gate) await gate.promise
    // A late bridge acknowledgement may arrive after close; it cannot recreate the native host.
    if (generation !== nativeGeneration) return
    if (!args.recoverySession) changeUrl(args.url)
  },
  state: async () => {stateReads++; return {...current}},
  tabs: async (args?: {includeState?: boolean}) => {
    tabReads++
    return {tabs:tabList.map(tab => ({...tab})), state:args?.includeState ? {...current} : undefined}
  },
  setBounds: async (value: Bounds) => {
    bounds.push({ ...value })
    const gate = boundsGate
    if (gate) await gate.promise
  },
  navigate: async (command: { action: string; url?: string }) => {
    commands.push({ ...command })
    bridgeOrder.push(command.action)
    if (command.action === 'downloads') return
    if (command.action === 'new') {
      const gate = nextTabChange
      nextTabChange = null
      createTab('about:blank')
      emitNavigation('end')
      if (gate) await gate.promise
      return
    }
    if (command.action === 'url') {
      const generation = nativeGeneration
      const gate = nextNavigation
      nextNavigation = null
      changeUrl(command.url!, true)
      if (gate) await gate.promise
      if (generation !== nativeGeneration) return
      changeUrl(command.url!)
      return
    }
    if (command.action === 'home') changeUrl('about:blank')
    if (command.action === 'reload') {
      const tab = tabList.find(item => item.id === current.tabId)
      if (tab) { tab.error = undefined; tab.loading = false }
      current = { ...current, loading: false, error: null }
      emitNavigation('end')
    }
    if (command.action === 'stop') { current = { ...current, loading: false }; emitNavigation('state') }
    if (command.action === 'desktop') { current = { ...current, desktop: !current.desktop }; emitNavigation('end') }
  },
  activateTab: async ({ index }: { index: number }) => {
    const gate = nextTabChange
    nextTabChange = null
    const target = tabList[index]
    assert.ok(target)
    for (const tab of tabList) tab.active = tab === target
    current = { ...blank(), url: target.url, title: target.title, tabId: target.id,
      desktop: target.desktop ?? false, loading: target.loading, error: target.error ?? null }
    emitNavigation('state')
    if (gate) await gate.promise
  },
  removeTab: async ({ index }: { index: number }) => {
    tabList.splice(index, 1)
    tabList.forEach((tab, position) => { tab.index = position })
    if (!tabList.length) { current = blank(); listeners.get('closed')?.({}); return }
    const target = tabList.find(tab => tab.active) ?? tabList[0]
    await native.activateTab({ index: target.index })
  },
  close: async () => {
    closeCalls++
    nativeGeneration++
    current = blank()
    tabList = []
    listeners.get('closed')?.({})
  },
  updateScripts: async ({scripts}: {scripts: UserScript[]}) => {
    bridgeOrder.push('scripts')
    if (failScriptUpdate) throw new Error('脚本配置同步失败')
    scriptUpdates.push(scripts)
  },
  getBrowserContext: async () => ({privateMode: false, privacyCapabilities: {privateMode: true, clearSiteData: true, sharedSiteData: true}}),
  updateSettings: async ({settings}: {settings: Record<string, unknown>}) => {
    appliedSettings.push({...settings})
    if (settingsGate) await settingsGate.promise
  },
  openPrivate: async () => {privateLaunches++},
  closePrivate: async () => {},
  findInPage: async ({query}: {query: string}) => {findCalls.push(query); listeners.get('findResult')?.({tabId:current.tabId, activeMatch:0, count:query ? 2 : 0, done:true})},
  findNext: async () => {},
  clearFind: async () => {findCalls.push('')},
  clearSiteData: async ({url}: {url: string}) => {clearedSites.push(url)},
  copyPageAddress: async (params: {url: string; sensitive: boolean}) => {
    copiedUrls.push(params)
    if (copyGate) await copyGate
    if (clipboardWritesDenied) throw new Error('Clipboard unavailable')
    return {systemFeedback: clipboardSystemFeedback}
  },
  scanImages: async (request: {tabId:number;requestId:string}) => {
    const pageUrl = current.url!
    const gate = scanGate
    scanGate = null
    if (gate) await gate.promise
    return {...request, documentId:'test-document', pageUrl, items:[], truncated:false, inaccessibleFrames:0}
  },
  cancelImageRequests: async (request: unknown) => {imageCancels.push(request)},
}
Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: {
  writeText: async () => {throw new Error('WebView clipboard access denied')},
} })
mock.module('@capacitor/share', { namedExports: { Share: {
  share: async ({url}: {url: string}) => {sharedUrls.push(url); if (shareGate) await shareGate},
} } })

mock.module('@capacitor/core', { namedExports: {
  WebPlugin: class {}, CapacitorHttp: {}, Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true },
  SystemBars: { setStyle: async () => {} }, SystemBarsStyle: { Light: 'LIGHT', Dark: 'DARK' },
  registerPlugin: () => native,
} })
mock.module('../src/components/InkVideoPlayer.tsx', { namedExports: {
  InkVideoPlayer: ({ src, title, resources, animateFullscreen }: { src: string; title: string; resources: MediaResourceDescriptor[]; animateFullscreen?: boolean }) =>
    <div data-test-player data-animate-fullscreen={animateFullscreen} data-src={src} data-title={title} data-resources={JSON.stringify(resources.map(resource => resource.url))}/>,
} })
const { createRoot } = await import('react-dom/client')
const { BrowserWorkspace } = await import('../src/features/browser/BrowserWorkspace')
const { BrowserLauncher } = await import('../src/features/browser/BrowserLauncher')
const { BROWSER_OPEN_EVENT, openBrowserWithUrl } = await import('../src/features/browser/browserOpen')
const { dismissTopHardwareBackLayer } = await import('../src/lib/hardwareBackStack')
const root = createRoot(document.getElementById('root')!)
const videoManager = createVideoSessionManager()
function Harness({ recoverySession }: { recoverySession?: BrowserRecoverySession }) {
  const [open, setOpen] = useState(true)
  return open ? <VideoSessionManagerContext.Provider value={videoManager}>
    <BrowserWorkspace recoverySession={recoverySession} onExit={() => { exits++; setOpen(false) }}/>
  </VideoSessionManagerContext.Provider> : <div data-reader>有所闻</div>
}
async function mount(preserveStorage = false, recoverySession?: BrowserRecoverySession, strict = false, privateMode = false) {
  await act(async () => root.render(null))
  if (!preserveStorage) {
    storage.clear()
    storage.set(SHORTCUTS, JSON.stringify([{ name: 'Linux.do', url: 'https://linux.do/' }]))
  }
  failedStorageKey = null
  settingsGate = null
  copyGate = null
  clipboardSystemFeedback = false
  clipboardWritesDenied = false
  shareGate = null
  copiedUrls.length = 0
  sharedUrls.length = 0
  current = blank()
  tabList = []
  nextTabId = 1
  nextOpen = null
  nextNavigation = null
  nextTabChange = null
  openCalls.length = 0
  bounds.length = 0
  commands.length = 0
  closeCalls = 0
  scriptUpdates.length = 0
  boundsGate = null
  bridgeOrder.length = 0
  failScriptUpdate = false
  exits = 0
  if (privateMode) storage.set('newsnook:browser:preferences:v1', JSON.stringify({privateMode: true}))
  const content = <Harness key={++fixture} recoverySession={recoverySession}/>
  await act(async () => root.render(strict ? <React.StrictMode>{content}</React.StrictMode> : content))
}
const select = (selector: string): Element => {
  const result = document.querySelector(selector)
  assert.ok(result, 'Missing ' + selector)
  return result
}
const button = (label: string, scope: ParentNode = document): Element => {
  const result = [...scope.querySelectorAll('button')].find(control => {
    const text = control.textContent?.trim() ?? ''
    return control.getAttribute('aria-label') === label || text === label
      || (text.endsWith(label) && /^\d+$/.test(text.slice(0, -label.length)))
  })
  assert.ok(result, 'Missing action: ' + label)
  return result
}
async function click(control: Element) {
  await act(async () => { control.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true })) })
}
async function enter(label: string, value: string) {
  const input = select('input[aria-label="' + label + '"]') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    if (setter) setter.call(input, value)
    else input.value = value
    input.dispatchEvent(new window.Event('input', { bubbles: true, cancelable: true }))
    input.dispatchEvent(new window.Event('change', { bubbles: true, cancelable: true }))
  })
}
async function submit(scope = '[aria-label="搜索与地址"]') {
  const form = select(scope + ' form')
  await act(async () => { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
}
async function back() {
  await act(async () => { assert.equal(dismissTopHardwareBackLayer(), true, 'visible browser layer handles back') })
}
async function escape() {
  await act(async () => {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'key', { value: 'Escape' })
    window.dispatchEvent(event)
  })
}
const toolsSelector = '[role="dialog"][aria-label="网页工具"]'
const siteSelector = '[role="dialog"][aria-label="网站信息"]'
async function menu(label: string) {
  await click(button('网页工具'))
  await click(button(label, select(toolsSelector)))
  assert.ok(!document.querySelector(toolsSelector), 'activating ' + label + ' dismisses the origin menu')
}
async function visit(url = 'https://linux.do/') {
  await click(button('搜索或输入网址'))
  await enter('搜索或输入网址', url)
  await submit()
  assert.equal(current.url, url)
}
async function observe(tabId: number, pageUrl: string, url: string) {
  await act(async () => {
    listeners.get('mediaEvent')?.({ tabId, type: 'page', pageUrl })
    listeners.get('mediaEvent')?.({ tabId, type: 'observation', observation: {
      source: 'network', pageUrl, url, mimeType: 'video/mp4', mediaKind: 'video', timestamp: Date.now(),
    } })
  })
}
async function playFirst() {
  await menu('媒体资源')
  const play = select('[role="dialog"][aria-label="媒体资源"] button[aria-label^="播放 "]')
  await click(play)
  return select('[data-test-player]')
}

try {
  // Legacy WebViews discard an entire selector group when it contains the
  // unsupported :focus-visible pseudo-class. Keep the keyboard fallback separate.
  const focusStyles = postcss.parse(readFileSync(new URL('../src/features/browser/browser.css', import.meta.url), 'utf8'))
  const cssRules = focusStyles.nodes.filter(rule => rule.type === 'rule')
  const touchRule = cssRules.find(rule => rule.selector.includes('.browser-workspace button:focus,') && rule.selector.includes('.browser-workspace a:focus'))
  assert.ok(touchRule && touchRule.nodes.some(node => node.type === 'decl' && node.prop === 'outline' && node.value === 'none'),
    'touch-focused browser buttons have no persistent outline even without :focus-visible')
  const keyboardRule = cssRules.find(rule => rule.selector.includes(".browser-workspace[data-focus-input='keyboard'] button:focus"))
  assert.ok(keyboardRule && !keyboardRule.selector.includes(':focus-visible'),
    'legacy keyboard focus fallback must not share a selector group with an unsupported pseudo-class')
  assert.ok(keyboardRule.nodes.some(node => node.type === 'decl' && node.prop === 'outline' && node.value.includes('2px')),
    'legacy hardware keyboard focus stays visible')
  await mount()
  // A touch-focused address button must never retain the legacy WebView focus
  // outline; keyboard/D-pad navigation must still have an explicit focus cue.
  const browserRoot = select('.browser-workspace') as HTMLElement
  const addressButton = button('搜索或输入网址')
  await act(async () => {
    const tab = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.defineProperty(tab, 'key', { value: 'Tab' })
    addressButton.dispatchEvent(tab)
  })
  assert.equal(browserRoot.dataset.focusInput, 'keyboard', 'Tab enables visible legacy keyboard focus')
  await act(async () => addressButton.dispatchEvent(new window.Event('pointerdown', { bubbles: true })))
  assert.equal(browserRoot.dataset.focusInput, 'pointer', 'touch/pen/mouse must clear the keyboard focus flag')
  await visit('https://tools.example/fixture')
  const toolUrl = current.url!
  const copyPending = deferred()
  copyGate = copyPending.promise
  await menu('复制网址')
  assert.deepEqual(copiedUrls, [{url: toolUrl, sensitive: false}], 'the tap writes the current URL through the Android clipboard even when WebView denies access')
  assert.equal(bounds.at(-1)?.visible, true, 'the native page is visible while clipboard is pending')
  await click(button('网页工具'))
  await act(async () => copyPending.resolve())
  assert.ok(document.querySelector(toolsSelector), 'a late clipboard result does not close a reopened menu')
  assert.match(document.querySelector('[role="status"]')?.textContent ?? '', /网址已复制/)
  await back()
  await click(button('关闭提示'))
  clipboardSystemFeedback = true
  await menu('复制网址')
  assert.equal(document.querySelector('[aria-label="关闭提示"]'), null, 'system clipboard feedback is not duplicated')
  clipboardSystemFeedback = false
  clipboardWritesDenied = true
  await menu('复制网址')
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /复制失败/)
  clipboardWritesDenied = false
  await click(button('关闭提示'))

  const sharePending = deferred()
  shareGate = sharePending.promise
  await menu('分享网页')
  assert.deepEqual(sharedUrls, [toolUrl], 'share starts with the original activation, not after a deferred close')
  assert.equal(bounds.at(-1)?.visible, true)
  await act(async () => sharePending.resolve())
  assert.equal(document.querySelector(toolsSelector), null)

  await menu('添加书签')
  assert.match(document.querySelector('[role="status"]')?.textContent ?? '', /已添加书签/)
  await menu('已加书签')
  assert.match(document.querySelector('[role="status"]')?.textContent ?? '', /已移除书签/)
  await menu('书签')
  assert.ok(document.querySelector('[role="dialog"][aria-label="书签"]'))
  assert.equal(bounds.at(-1)?.visible, false, 'navigating to the next sheet does not uncover the web page')
  await back()
  assert.equal(document.querySelector('[role="dialog"][aria-label="书签"]'), null)
  assert.equal(document.querySelector(toolsSelector), null, 'Back returns to the page, not the tools menu')
  await menu('页内查找')
  assert.ok(document.querySelector('[aria-label="在网页中查找"]'))
  await back()
  await menu('添加到主页')
  assert.ok(document.querySelector('[role="dialog"][aria-label="添加快捷方式"]'))
  await back()
  assert.equal(document.querySelector(toolsSelector), null)

  await click(button('网站信息'))
  await click(button('复制网址', select(siteSelector)))
  assert.equal(document.querySelector(siteSelector), null, 'website info copy returns to the page')
  assert.equal(copiedUrls.length, 4)
  await click(button('网站信息'))
  await click(button('分享网页', select(siteSelector)))
  assert.equal(document.querySelector(siteSelector), null, 'website info share returns to the page')
  assert.equal(sharedUrls.length, 2)
  await click(button('网站信息'))
  const clearCount = clearedSites.length
  await click(button('清除此网站数据', select(siteSelector)))
  assert.equal(document.querySelector(siteSelector), null)
  assert.ok(document.querySelector('[role="dialog"][aria-label="清除此网站数据"]'))
  assert.equal(clearedSites.length, clearCount, 'destructive action still requires explicit confirmation')
  await back()
  assert.equal(document.querySelector('[role="dialog"][aria-label="清除此网站数据"]'), null)
  assert.equal(document.querySelector(siteSelector), null, 'cancelling confirmation does not restore the origin menu')
  assert.equal(clearedSites.length, clearCount)

  const settingsPending = deferred()
  settingsGate = settingsPending
  await menu('隐私模式')
  assert.equal(appliedSettings.at(-1)?.privateMode, true, 'native settings begin while the menu dismisses')
  const historyBeforePrivateAck = storage.get(HISTORY)
  await act(async () => changeUrl('https://tools.example/in-flight-privacy'))
  assert.equal(storage.get(HISTORY), historyBeforePrivateAck, 'waiting for the native switch cannot record private history')
  settingsGate = null
  await act(async () => settingsPending.resolve())
  assert.equal(current.url, 'https://tools.example/in-flight-privacy')
  await menu('复制网址')
  assert.deepEqual(copiedUrls.at(-1), {url: current.url, sensitive: true}, 'hide private URLs from the system clipboard preview')
  console.log('Browser action sheets dismiss immediately, preserve next surfaces and destructive confirmation, and keep privacy guarded during native acknowledgement OK')

  await mount()
  await visit('https://historical.example/regular-search')
  const normalHistoryBeforeIncognito = storage.get(HISTORY)
  await menu('主页')
  await menu('无痕模式')
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1') || '{}').incognitoMode, true)
  await click(button('网页工具'))
  assert.equal(button('无痕模式', select(toolsSelector)).getAttribute('aria-pressed'), 'true')
  assert.ok(button('浏览历史', select('[role="dialog"][aria-label="网页工具"]')).hasAttribute('disabled'), 'incognito cannot expose previously saved normal history')
  await back()
  assert.equal(document.querySelector('.browser-start-brand h1')?.textContent, '无痕模式')
  assert.ok(!document.body.textContent?.includes('无痕模式 · 保留缓存与登录状态'), 'no top banner occupies the page viewport')
  assert.ok(!document.querySelector('#browser-recent-title'))
  assert.ok(!Array.from(document.querySelectorAll('.browser-start-navigation button')).some(item => item.textContent?.trim() === '历史'), 'incognito start hides normal history shortcut')
  await click(button('首页搜索或输入网址'))
  assert.ok(!document.querySelector('.browser-search-history'), 'incognito search suggestions never include normal history')
  await back()
  assert.equal(storage.get(HISTORY), normalHistoryBeforeIncognito, 'entering incognito preserves existing normal history without adding records')
  await mount(true)
  assert.equal(document.querySelector('.browser-start-brand h1')?.textContent, '无痕模式', 'reopening retains the saved mode and heading')
  await visit('https://incognito.example/private-bookmark')
  const normalBookmarksBefore = storage.get(MARKS)
  await menu('添加书签')
  assert.equal(storage.get(MARKS), normalBookmarksBefore, 'incognito saves leave normal bookmarks untouched')
  assert.ok(JSON.parse(storage.get(PRIVATE_MARKS) || '[]').some((item: {url: string}) => item.url.includes('incognito.example')))
  await menu('书签')
  assert.ok(!document.querySelector('section[aria-label="书签"]')?.textContent?.includes('incognito.example'))
  for (let i = 0; i < 4; i++) await click(select('section[aria-label="书签"] h2 button'))
  assert.ok(!document.querySelector('section[aria-label="书签"]')?.textContent?.includes('incognito.example'), 'four taps do not reveal incognito bookmarks')
  await click(select('section[aria-label="书签"] h2 button'))
  assert.ok(button('打开：incognito.example'))
  await back()
  await menu('书签')
  assert.ok(!document.querySelector('section[aria-label="书签"]')?.textContent?.includes('incognito.example'), 'reopening locks the collection again')
  await back()
  await menu('已加书签')
  assert.equal(JSON.parse(storage.get(PRIVATE_MARKS) || '[]').length, 0, 'incognito unbookmark removes only the private save')
  assert.equal(storage.get(MARKS), normalBookmarksBefore)
  await menu('主页')
  await menu('无痕模式')
  assert.equal(document.querySelector('.browser-start-brand h1')?.textContent, '浏览器')
  console.log('Incognito shortcut, selected state, persistent start title and removed top banner OK')

  await mount()
  await visit('https://public.example/before-private')
  await menu('添加书签')
  const publicMarks = storage.get(MARKS)
  const publicHistory = storage.get(HISTORY)
  const sameTab = current.tabId
  const sameOpenCalls = openCalls.length
  await menu('隐私模式')
  assert.equal(privateLaunches, 0, 'privacy is a persistent recording preference, not another native activity')
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1') || '{}').privateMode, true, 'privacy switch persists immediately')
  assert.equal(current.tabId, sameTab, 'privacy switch retains the current tab')
  assert.equal(openCalls.length, sameOpenCalls, 'privacy switch never recreates the browser')
  await visit('https://private.example/never-record')
  assert.equal(storage.get(HISTORY), publicHistory, 'private navigation preserves old history without adding a new visit')
  failedStorageKey = PRIVATE_MARKS
  await menu('添加书签')
  assert.equal(storage.has(PRIVATE_MARKS), false, 'failed private-bookmark writes must never claim success')
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /保存失败/)
  failedStorageKey = null
  await menu('添加书签')
  assert.equal(storage.get(MARKS), publicMarks, 'private-mode bookmark saves must not change public bookmarks')
  assert.ok(JSON.parse(storage.get(PRIVATE_MARKS) || '[]').some((item: {url: string}) => item.url.includes('never-record')),
    'private-mode bookmarks persist separately after an explicit save')
  await menu('书签')
  const bookmarksPanel = () => select('section[aria-label="书签"]')
  assert.ok(bookmarksPanel().textContent?.includes('public.example'), 'public bookmarks remain accessible in private mode')
  assert.ok(!bookmarksPanel().textContent?.includes('private.example'), 'bookmarks are locked by default')
  for (let i = 0; i < 4; i++) await click(select('section[aria-label="书签"] h2 button'))
  assert.ok(!bookmarksPanel().textContent?.includes('private.example'), 'four title taps are insufficient')
  await click(select('section[aria-label="书签"] h2 button'))
  assert.ok(button('打开：private.example'), 'fifth title tap reveals explicitly saved private bookmark')
  await back()
  await menu('书签')
  assert.ok(!bookmarksPanel().textContent?.includes('private.example'), 'leaving and reopening the panel re-locks it')
  await mount(true)
  await visit('https://private.example/after-reopen')
  assert.equal(storage.get(HISTORY), publicHistory, 'privacy preference remains effective after reopening the browser')
  await menu('隐私模式')
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1') || '{}').privateMode, false)
  await menu('书签')
  assert.ok(bookmarksPanel().textContent?.includes('public.example'), 'normal mode keeps public bookmarks visible')
  assert.ok(!bookmarksPanel().textContent?.includes('never-record'), 'normal mode does not reveal private bookmarks')
  assert.ok(!document.querySelector('section[aria-label="书签"] h2 button'), 'normal mode title remains static')
  await back()
  await act(async () => listeners.get('navigation')?.({...current, privateMode: false, recordHistory: false, phase: 'end'}))
  assert.equal(storage.get(HISTORY), publicHistory, 'a late completion from a private document cannot backfill history after the switch turns off')
  await visit('https://public.example/after-private')
  const publicVisits = JSON.parse(storage.get(HISTORY) || '[]') as {url: string}[]
  assert.ok(publicVisits.some(item => item.url.includes('after-private')), 'new public visits resume after disabling privacy')
  assert.equal(publicVisits.some(item => item.url.includes('private.example')), false, 'private visits are never written back later')

  // End-to-end scoped deletion and confirmation: neither path can mutate normal bookmarks.
  await menu('隐私模式')
  await menu('书签')
  for (let i = 0; i < 5; i++) await click(select('section[aria-label="书签"] h2 button'))
  await click(button('更多操作：private.example'))
  await click(button('删除'))
  assert.ok(JSON.parse(storage.get(PRIVATE_MARKS) || '[]').length, 'private bookmark deletion waits for confirmation')
  await click(button('确认删除'))
  assert.deepEqual(JSON.parse(storage.get(PRIVATE_MARKS) || '[]'), [], 'private removal updates only the private collection')
  assert.equal(storage.get(MARKS), publicMarks, 'private removal leaves normal bookmarks byte-identical')
  await back()
  await visit('https://private.example/second-bookmark')
  await menu('添加书签')
  await menu('书签')
  for (let i = 0; i < 5; i++) await click(select('section[aria-label="书签"] h2 button'))
  assert.ok(button('打开：private.example'))
  await click(button('管理隐私书签'))
  await click(button('清空隐私书签'))
  assert.ok(document.body.textContent?.includes('不影响普通书签'), 'private clear warns about its isolated scope')
  await click(button('确认删除'))
  assert.deepEqual(JSON.parse(storage.get(PRIVATE_MARKS) || '[]'), [], 'private clear actually persists an empty private list')
  assert.equal(storage.get(MARKS), publicMarks, 'private clear never removes normal bookmarks')
  console.log('Persistent privacy: scoped saving, isolated removal, hidden reveal and restart persistence OK')

  await mount()
  await visit()
  const scriptTab = current.tabId
  const enabledScript = installUserScript('// ==UserScript==\n// @name Reload regression\n// @match https://linux.do/*\n// ==/UserScript==\nvoid 0')
  const disabledScript = {...installUserScript('// ==UserScript==\n// @name Disabled regression\n// @match https://linux.do/*\n// ==/UserScript==\nvoid 0'), enabled: false}
  const unrelatedScript = installUserScript('// ==UserScript==\n// @name Other site\n// @match https://example.com/*\n// ==/UserScript==\nvoid 0')
  saveUserScripts([enabledScript, disabledScript, unrelatedScript])
  bridgeOrder.length = 0
  await click(button('刷新'))
  assert.deepEqual(bridgeOrder, ['scripts', 'reload'], 'refresh sends the latest enabled script snapshot before navigation')
  assert.deepEqual(scriptUpdates.at(-1)?.map(script => script.id), [enabledScript.id, unrelatedScript.id])
  assert.equal(current.tabId, scriptTab, 'script refresh retains the existing native tab')
  await act(async () => {
    current = {...current, activeScriptCount: 1, matchedScriptCount: 2}
    emitNavigation('state')
  })
  await click(button('网页工具'))
  assert.equal(button('用户脚本').textContent?.trim(), '1用户脚本', 'the badge reports native execution, not the three installed scripts')
  await click(button('用户脚本'))
  assert.match(document.body.textContent ?? '', /此页已运行 1 个脚本/)
  assert.match(document.body.textContent ?? '', /匹配此网页 1 个/, 'matching uses the latest enabled local scripts for this URL, independently of the native runtime snapshot')
  await click(button('刷新网页'))
  assert.equal(document.querySelector('[aria-label="用户脚本管理"]'), null, 'the manager offers a direct refresh back to the current page')
  assert.equal(current.tabId, scriptTab)
  failScriptUpdate = true
  const navigationsBeforeFailure = commands.length
  await click(button('刷新'))
  assert.equal(commands.length, navigationsBeforeFailure, 'a failed script sync never silently refreshes with stale bindings')
  assert.match(document.body.textContent ?? '', /脚本配置同步失败/)
  failScriptUpdate = false
  console.log('Script refresh: latest enabled snapshot, same tab, actual execution badge and sync failure boundary OK')

  await mount()
  await visit()
  await act(async () => {
    current = {...current, activeScriptCount: 0, matchedScriptCount: 0}
    emitNavigation('state')
  })
  await menu('用户脚本')
  const commandsBeforeInstall = commands.length
  const sourceInput = select('#userscript-source') as HTMLTextAreaElement
  const sourceSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
  const newSource = '// ==UserScript==\n// @name Live match regression\n// @match https://linux.do/*\n// ==/UserScript==\nvoid 0'
  await act(async () => {
    if (sourceSetter) sourceSetter.call(sourceInput, newSource)
    else sourceInput.value = newSource
    sourceInput.dispatchEvent(new window.Event('input', {bubbles: true, cancelable: true}))
    sourceInput.dispatchEvent(new window.Event('change', {bubbles: true, cancelable: true}))
  })
  await click(button('检查并安装'))
  await click(button('确认安装'))
  assert.equal(document.querySelector('[aria-label="脚本权限确认"]'), null)
  assert.match(document.body.textContent ?? '', /匹配此网页 1 个/, 'a newly installed enabled script is counted before the page is refreshed')
  assert.match(document.body.textContent ?? '', /此页已运行 0 个脚本/, 'installation does not claim execution before refresh')
  assert.equal(current.activeScriptCount, 0)
  assert.equal(current.matchedScriptCount, 0, 'the native runtime snapshot stays unchanged until reload')
  assert.equal(commands.length, commandsBeforeInstall, 'installing a script never silently refreshes the page')
  assert.ok(scriptUpdates.at(-1)?.some(script => script.name === 'Live match regression'), 'installation still updates the native script snapshot')
  await click(button('停用 Live match regression'))
  assert.match(document.body.textContent ?? '', /匹配此网页 0 个/, 'the live match count also excludes newly disabled scripts')
  assert.match(document.body.textContent ?? '', /此页已运行 0 个脚本/)
  console.log('Script matches: installed configuration updates immediately while native execution waits for refresh OK')

  // Media discovery must be a first-class, tab-scoped address-bar action, not a menu-only badge.
  await mount()
  await visit('https://watch.example/film#scene')
  const mediaTab = current.tabId!
  const addressMediaCount = () => select('.browser-address').getAttribute('data-browser-media-count')
  assert.equal(addressMediaCount(), '0')
  assert.equal(document.querySelector('.browser-media-indicator'), null)
  await observe(mediaTab, 'https://watch.example/film', 'https://cdn.example.com/movie.mp4?token=secret')
  await act(async () => { listeners.get('mediaEvent')?.({ tabId: mediaTab, type: 'observation', observation: {
    source: 'dom', pageUrl: 'https://watch.example/film', url: 'https://cdn.example.com/movie.mp4?token=secret',
    title: 'movie', titleSource: 'player', fromIframe: true, height: 1080, bitrate: 3200000, hasAudio: true,
  } }) })
  assert.equal(addressMediaCount(), '1', 'a hash-only navigation still belongs to the same document')
  assert.ok(select('.browser-media-indicator-count').textContent === '1')
  assert.equal(select('.browser-address-label').textContent?.trim(),'watch.example','the host remains the location, even at first media arrival')
  assert.ok(select('[data-browser-media-prompt]').textContent?.includes('发现 1 个视频'), 'the first discovery stays announced from the address bar')
  await click(button('搜索或输入网址'))
  assert.ok(select('[aria-label="搜索与地址"]'), 'media discovery never replaces the URL/search action')
  await back()
  const directMediaButton = select('button[aria-label^="媒体资源，发现 1 个视频"]')
  const scansBefore = commands.filter(command => command.action === 'scanMedia').length
  await click(directMediaButton)
  assert.ok(select('[role="dialog"][aria-label="媒体资源"]'), 'address-bar badge opens the real media sheet')
  assert.equal(commands.filter(command => command.action === 'scanMedia').length, scansBefore + 1)
  assert.equal(select('[role="dialog"][aria-label="媒体资源"] ul').querySelectorAll('li').length, 1)
  const sheetText = select('[role="dialog"][aria-label="媒体资源"]').textContent || ''
  assert.match(sheetText, /movie/)
  assert.match(sheetText, /cdn\.example\.com/)
  assert.match(sheetText, /iframe/)
  assert.match(sheetText, /1080p/)
  assert.match(sheetText, /3\.2 Mbps/)
  assert.doesNotMatch(select('[role="dialog"][aria-label="媒体资源"]').innerHTML, /token=|secret|https:/)
  const mediaPlay = button('播放 movie', select('[role="dialog"][aria-label="媒体资源"]'))
  assert.ok(mediaPlay.classList.contains('w-full'), 'the whole resource row starts playback')
  assert.ok(mediaPlay.querySelector('.browser-media-play[aria-hidden="true"] svg'), 'media action uses the restrained shared visual treatment')
  const agentIcon = button('AI 浏览助手').querySelector('svg')
  assert.equal(agentIcon?.getAttribute('width'), '22', 'the AI toolbar icon needs optical size parity with adjacent icons')
  assert.equal(agentIcon?.getAttribute('stroke-width'), '1.9', 'the AI icon must not appear thinner than adjacent controls')
  assert.equal(select('.browser-address').getAttribute('data-browser-media-prompt'), null, 'viewing media dismisses the introductory hint')
  assert.equal(select('.browser-media-strip').getAttribute('aria-expanded'), 'true', 'the direct action exposes its sheet state')
  await click(button('播放 movie', select('[role="dialog"][aria-label="媒体资源"]')))
  assert.ok(select('[data-test-player]'), 'the address-bar entry leads to the existing playback pipeline')
  assert.equal(select('[data-test-player]').getAttribute('data-animate-fullscreen'), 'true',
    'browser discovery must enable the animated fullscreen stage on the real playback page')
  assert.equal(addressMediaCount(), '0', 'dedicated playback does not keep showing a redundant discovery affordance')
  const revealGate = deferred()
  boundsGate = revealGate
  await click(button('返回网页'))
  assert.ok(select('[data-test-player]'), 'return keeps the player mounted until the native page acknowledges visibility')
  assert.equal(bounds.at(-1)?.visible, true, 'return first requests the original webpage to be visible')
  assert.equal(bounds.at(-1)?.animateReveal, true, 'the native compositor crossfades over the player')
  assert.equal(addressMediaCount(), '0', 'the player stays on screen while the bridge is pending')
  await act(async () => {
    boundsGate = null
    revealGate.resolve()
    await Promise.resolve()
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 215)) })
  assert.equal(Boolean(document.querySelector('[data-test-player]')), false, 'the player unmounts only after the native handoff settles')
  assert.equal(addressMediaCount(), '1', 'the count remains discoverable after playback')
  assert.equal(bounds.at(-1)?.capturePreviewOnHide, false, 'player handoff does not perform a JPEG snapshot')
  // Browser-owned Ink Player float is a persistent video session. The original
  // webpage must reappear behind the floating session without pausing it.
  await menu('媒体资源')
  await click(button('播放 movie', select('[role="dialog"][aria-label="媒体资源"]')))
  const browserOwner = select('[aria-label="NewsNook 网页浏览器"]') as HTMLElement
  const testFloatId = 'browser-video-float-qa'
  videoManager.register(testFloatId, {src:'https://cdn.example.com/movie.mp4', overlayContainer:browserOwner}, document.createElement('div'))
  await act(async () => { videoManager.float(testFloatId); await Promise.resolve() })
  assert.equal(bounds.at(-1)?.visible, true, 'browser page is revealed behind its own floating player')
  assert.equal(bounds.at(-1)?.animateReveal, true, 'floating playback preserves native compositor handoff')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 215)) })
  assert.equal(Boolean(document.querySelector('[data-test-player]')), false, 'full-page player overlay releases after website appears')
  assert.equal(videoManager.getSnapshot()[0]?.mode, 'floating', 'floating session survives browser handoff')
  videoManager.close(testFloatId)
  await click(button('标签页'))
  assert.equal(bounds.at(-1)?.capturePreviewOnHide, true, 'only the tab switcher captures a live thumbnail')
  const thumbnail = 'data:image/jpeg;base64,dGVzdA=='
  await act(async () => listeners.get('tabPreviewReady')?.({tabId: mediaTab, url: 'https://wrong.example/', preview: thumbnail}))
  assert.equal(Boolean(document.querySelector('.browser-tab-preview-img')), false, 'a stale thumbnail cannot overwrite a new document')
  await act(async () => listeners.get('tabPreviewReady')?.({tabId: mediaTab, url: current.url, preview: thumbnail}))
  assert.equal(select('.browser-tab-preview-img').getAttribute('src'), thumbnail, 'native worker completion updates the visible tab preview without remounting the panel')
  await click(button('新建标签页'))
  assert.equal(addressMediaCount(), '0', 'a blank tab never inherits another tab\'s media')
  await visit('https://other.example/another-film')
  const secondMediaTab = current.tabId!
  await observe(secondMediaTab, current.url!, 'https://cdn.example.com/other.mp4')
  assert.equal(addressMediaCount(), '1')
  await click(button('标签页'))
  await click(button('打开标签页：watch.example'))
  assert.equal(current.tabId, mediaTab)
  assert.equal(addressMediaCount(), '1', 'switching back restores that tab\'s count')
  assert.equal(select('.browser-address').getAttribute('data-browser-media-prompt'), null, 'already-announced pages do not repeatedly prompt')
  await visit('https://watch.example/other-film')
  assert.equal(addressMediaCount(), '0', 'navigation immediately hides the stale page media even before native reset arrives')
  await click(button('网页工具'))
  await click(button('媒体资源', select('[role="dialog"][aria-label="网页工具"]')))
  assert.equal(select('[role="dialog"][aria-label="媒体资源"]').querySelector('ul'), null, 'the existing sheet also rejects stale previous-page resources')
  await back()

  await mount(false, undefined, false, true)
  await visit('https://private.example/film?session=sensitive')
  const storageBeforeDiscovery = [...storage.entries()]
  await observe(current.tabId!, current.url!, 'https://media.example.org/private-clip.mp4?token=secret')
  assert.equal(addressMediaCount(), '1', 'private browsing still has working in-memory discovery')
  assert.deepEqual([...storage.entries()], storageBeforeDiscovery, 'media discovery never saves URLs or temporary notices to storage')
  console.log('Browser media entry: visible discovery, direct sheet, playback, tab isolation, stale navigation and privacy OK')

  // Exercise the actual native producer's route with the mounted React session.
  await mount()
  await visit()
  const java = readFileSync('android/app/src/main/java/com/aizeek/newsnook/BrowserHostPlugin.java','utf8')
  const callback = java.split('void onProgressChanged(WebView web, int percent)')[1].split('@Override')[0]
  assert.match(java, /result.put\("state", tabState\(current\)\)/)
  const beforeBurst = stateReads + tabReads
  await act(async () => {
    for (let i = 0; i < 8; i++) emitNavigation('state')
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  assert.equal(stateReads + tabReads - beforeBurst, 1, 'same-frame state events reuse one native snapshot')
  const dedicated = callback.includes('notifyListeners("loadProgress"')
  assert.ok(dedicated || callback.includes('sendNavigation(tab.url, "state")'))
  Object.assign(current,{loading:true,progress:0,documentId:'doc-active'})
  await act(async()=>emitNavigation('start'))
  const beforeReads = stateReads + tabReads
  for (const progress of [10,20,30,40,50,60,70,80,90,100]) {
    current.progress=progress
    await act(async()=> dedicated ? listeners.get('loadProgress')?.({tabId:current.tabId,documentId:'doc-active',progress}) : emitNavigation('state'))
    assert.equal(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'),String(progress))
  }
  console.log('10 native progress milestones: full snapshot bridge reads =',stateReads+tabReads-beforeReads)
  assert.equal(stateReads+tabReads-beforeReads,0)
  await act(async()=>listeners.get('loadProgress')?.({tabId:current.tabId,documentId:'prior-document',progress:20}))
  assert.equal(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'),'100')
  for (let iteration = 1; iteration <= 3; iteration++) {
    await mount()
    await click(button('Linux.do'))
    assert.equal(current.url, 'https://linux.do/', 'shortcut opens the actual page')
    assert.equal(openCalls[0].visible, false, 'new native hosts start hidden until their React bounds are committed')
    assert.equal(bounds.at(-1)?.visible, true)
    const originalTab = current.tabId
    const workspace = select('[aria-label="NewsNook 网页浏览器"]') as HTMLElement
    assert.equal(workspace.style.paddingTop, 'var(--sat)', 'website controls must clear the status bar even when the address bar is at the bottom')
    await click(button('搜索或输入网址'))
    assert.equal(bounds.at(-1)?.visible, false, 'search hides native input interception')
    assert.equal(workspace.style.paddingTop, 'var(--sat)', 'browser controls still avoid the status bar')
    await back()
    assert.equal(document.querySelector('[aria-label="搜索与地址"]'), null)
    assert.equal(current.tabId, originalTab, 'dismissing search restores the same tab')
    assert.equal(exits, 0)
    assert.equal(bounds.at(-1)?.visible, true)

    await menu('浏览历史')
    await click(button('清空浏览历史'))
    assert.ok(document.querySelector('[role="dialog"][aria-label="清空浏览历史"]'))
    const commandCount = commands.length
    await back()
    assert.equal(document.querySelector('[role="dialog"][aria-label="清空浏览历史"]'), null, 'back dismisses only the top confirmation')
    assert.ok(document.querySelector('[aria-label="浏览历史"]'), 'history remains under its confirmation')
    assert.equal(commands.length, commandCount, 'confirmation back cannot navigate the webpage')
    assert.equal(bounds.at(-1)?.visible, false)
    await back()
    assert.equal(bounds.at(-1)?.visible, true)
    assert.equal(JSON.parse(storage.get(HISTORY)!).length, 1, 'canceling a clear preserves history')

    await mount()
    await click(button('Linux.do'))
    await menu('用户脚本')
    const scriptSource = '// ==UserScript==\n// @name Escape draft\n// @match https://linux.do/*\n// ==/UserScript==\nvoid 0'
    const scriptFile = select('[aria-label="用户脚本管理"] input[type="file"]')
    Object.defineProperty(scriptFile, 'files', { configurable: true, value: [new File([scriptSource], 'escape.user.js')] })
    await act(async () => { scriptFile.dispatchEvent(new window.Event('change', { bubbles: true })) })
    await click(button('检查并安装'))
    assert.ok(document.querySelector('[role="dialog"][aria-label="脚本权限确认"]'))
    await escape()
    assert.equal(document.querySelector('[role="dialog"][aria-label="脚本权限确认"]'), null, 'Escape dismisses only script permission confirmation')
    assert.ok(document.querySelector('[role="dialog"][aria-label="用户脚本管理"]'), 'one Escape cannot reach the workspace listener and close the script manager')
    assert.equal((select('#userscript-source') as HTMLTextAreaElement).value, scriptSource, 'Escape preserves the script draft')
    assert.equal(exits, 0)
    assert.equal(bounds.at(-1)?.visible, false)
    await escape()
    assert.equal(document.querySelector('[role="dialog"][aria-label="用户脚本管理"]'), null)
    assert.equal(bounds.at(-1)?.visible, true, 'a second Escape restores the same webpage')
    assert.equal(current.url, 'https://linux.do/')

    await mount()
    await menu('下载管理')
    assert.equal(commands.filter(command => command.action === 'downloads').length, 1, 'downloads work before any webpage is opened')
    assert.equal(openCalls.length, 0, 'downloads do not create a spare browser tab')
    await menu('新建标签')
    assert.equal(openCalls.length, 1)
    assert.equal(openCalls[0].url, 'about:blank', 'cold-start new tab creates a blank native tab')
    assert.equal(tabList.length, 1)
    assert.equal(bounds.at(-1)?.visible, false, 'the native blank page cannot cover the React start page')
    assert.ok(document.querySelector('.browser-start'))
    const blankTab = current.tabId
    await click(button('Linux.do'))
    assert.equal(current.tabId, blankTab, 'the first URL reuses the blank tab')
    assert.equal(openCalls.length, 1)
    assert.equal(commands.filter(command => command.action === 'url').length, 1)

    await mount()
    // Preparing a first page's @require dependencies may keep native open unresolved.
    const slowScriptOpen = deferred()
    let openAcknowledged = false
    void slowScriptOpen.promise.then(() => { openAcknowledged = true })
    nextOpen = slowScriptOpen
    await click(button('Linux.do'))
    assert.equal(openCalls.length, 1)
    assert.equal(current.loading, true)
    assert.ok(document.querySelector('[role="progressbar"][aria-label="网页加载进度"]'))
    const stopLoading = button('停止加载') as HTMLButtonElement
    assert.equal(stopLoading.disabled, false, 'a pending first open must leave cancellation available')
    await click(stopLoading)
    assert.equal(openAcknowledged, false, 'the open acknowledgement remains pending during cancellation')
    assert.equal(commands.filter(command => command.action === 'stop').length, 1, 'stop reaches the native host before open completes')
    assert.equal(current.loading, false)
    assert.equal(document.querySelector('[role="progressbar"][aria-label="网页加载进度"]'), null, 'stopping refreshes the loading state immediately')
    await act(async () => slowScriptOpen.resolve())
    assert.equal(openCalls.length, 1, 'cancellation does not create another native page')

    await mount()
    const returningDuringOpen = deferred()
    let returningOpenAcknowledged = false
    void returningDuringOpen.promise.then(() => { returningOpenAcknowledged = true })
    nextOpen = returningDuringOpen
    await click(button('Linux.do'))
    assert.equal(current.url, 'https://linux.do/', 'the pending first open has already published its page address')
    assert.equal(current.loading, true)
    await back()
    assert.equal(returningOpenAcknowledged, false, 'hardware Back does not wait for script preparation or the first native open acknowledgement')
    assert.equal(exits, 1, 'hardware Back exits when the first native open is not ready')
    assert.equal(closeCalls, 1, 'hardware Back immediately closes the pending native host')
    assert.ok(document.querySelector('[data-reader]'))
    const boundsBeforeLateBackOpen = bounds.length
    await act(async () => returningDuringOpen.resolve())
    assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null, 'a canceled first open cannot restore the browser after hardware Back')
    assert.ok(document.querySelector('[data-reader]'))
    assert.equal(exits, 1, 'the late acknowledgement cannot trigger a second exit')
    assert.equal(bounds.length, boundsBeforeLateBackOpen, 'a canceled first open cannot publish visible native bounds')

    await mount()
    const firstOpen = deferred()
    nextOpen = firstOpen
    await click(button('搜索或输入网址'))
    await click(button('Bing'))
    assert.equal(openCalls.length, 0, 'selecting a provider with an empty draft never opens a website')
    await enter('搜索或输入网址', 'browser settings')
    await submit()
    assert.equal(openCalls[0].visible, false, 'pending initial opens never raise native content over the search panel')
    await click(button('取消', select('[aria-label="搜索与地址"]')))
    await click(button('网页工具'))
    await act(async () => firstOpen.resolve())
    assert.ok(document.querySelector('[role="dialog"][aria-label="网页工具"]'), 'finishing an old open cannot dismiss a later menu')
    assert.equal(bounds.at(-1)?.visible, false)
    await back()
    assert.equal(bounds.at(-1)?.visible, true)

    await mount()
    await click(button('Linux.do'))
    const openingA = deferred()
    nextNavigation = openingA
    await click(button('搜索或输入网址'))
    await enter('搜索或输入网址', 'https://example.com/a')
    await submit()
    const submittedCount = commands.filter(command => command.action === 'url').length
    assert.equal(submittedCount, 1)
    await submit()
    assert.equal(commands.filter(command => command.action === 'url').length, 1, 'Enter cannot enqueue a duplicate while pending')
    await click(button('取消', select('[aria-label="搜索与地址"]')))
    await click(button('搜索或输入网址'))
    await enter('搜索或输入网址', 'new draft B')
    await act(async () => openingA.resolve())
    assert.ok(document.querySelector('[aria-label="搜索与地址"]'), 'an unmounted submit cannot close the newly opened search panel')
    assert.equal((select('input[aria-label="搜索或输入网址"]') as HTMLInputElement).value, 'new draft B')
    assert.equal(bounds.at(-1)?.visible, false)
    await back()
    assert.equal(bounds.at(-1)?.visible, true)

    const openingC = deferred()
    nextNavigation = openingC
    await click(button('搜索或输入网址'))
    await enter('搜索或输入网址', 'https://example.com/c')
    await submit()
    await enter('搜索或输入网址', 'keep edited draft')
    await act(async () => openingC.resolve())
    assert.ok(document.querySelector('[aria-label="搜索与地址"]'), 'a submitted draft cannot dismiss later edits in the same panel')
    assert.equal((select('input[aria-label="搜索或输入网址"]') as HTMLInputElement).value, 'keep edited draft')

    await mount()
    await click(button('Linux.do'))
    await click(button('搜索或输入网址'))
    assert.equal((select('input[aria-label="搜索或输入网址"]') as HTMLInputElement).value, 'https://linux.do/', 'active page pre-fills address input when clicking toolbar address')
    await click(button('取消', select('[aria-label="搜索与地址"]')))
    const tabBeforeSwitch = current.tabId!
    await click(button('标签页'))
    await click(button('新建标签页'))
    await visit('https://other.example/watch')
    await observe(current.tabId!, current.url!, 'https://media.example.com/switching.mp4')
    await playFirst()
    const switchingTab = deferred()
    await click(button('标签页'))
    const activationReads = stateReads + tabReads
    nextTabChange = switchingTab
    await click(button('打开标签页：Linux.do'))
    await back()
    await click(button('网页工具'))
    await act(async () => switchingTab.resolve())
    console.log("tab selection: full snapshot bridge reads =",stateReads+tabReads-activationReads)
    assert.equal(stateReads+tabReads-activationReads,1, 'selection reads state and tabs in a single native call')
    assert.equal(current.tabId, tabBeforeSwitch)
    assert.ok(document.querySelector('[role="dialog"][aria-label="网页工具"]'), 'a delayed tab activation must preserve a later menu')
    assert.equal(document.querySelector('[data-test-player]'), null, 'completing a tab change still discards the previous tab player')
    assert.equal(bounds.at(-1)?.visible, false)
    await back()
    assert.equal(bounds.at(-1)?.visible, true)

    await observe(current.tabId!, current.url!, 'https://media.example.com/new-tab.mp4')
    await playFirst()
    const addingTab = deferred()
    await click(button('标签页'))
    nextTabChange = addingTab
    await click(button('新建标签页'))
    await back()
    await click(button('网页工具'))
    await act(async () => addingTab.resolve())
    assert.equal(current.url, 'about:blank')
    assert.equal(tabList.length, 3)
    assert.ok(document.querySelector('[role="dialog"][aria-label="网页工具"]'), 'a delayed new tab must preserve a later menu')
    assert.equal(document.querySelector('[data-test-player]'), null, 'a completed blank tab cannot retain another tab player after a menu opens')
    assert.equal(bounds.at(-1)?.visible, false)
    await back()
    assert.ok(document.querySelector('.browser-start'))
    assert.equal(bounds.at(-1)?.visible, false)

    await mount()
    const closingOpen = deferred()
    nextOpen = closingOpen
    await click(button('Linux.do'))
    await click(button('网页工具'))
    await click(button('返回有所闻', select('[role="dialog"][aria-label="网页工具"]')))
    assert.equal(exits, 1, 'the exit action completes while an open acknowledgement is pending')
    assert.equal(closeCalls, 1)
    assert.ok(document.querySelector('[data-reader]'))
    const finalBoundsCount = bounds.length
    await act(async () => closingOpen.resolve())
    assert.ok(document.querySelector('[data-reader]'), 'late open completion cannot restore the browser UI')
    assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null)
    assert.equal(bounds.length, finalBoundsCount, 'closed sessions cannot publish new native bounds')

    await mount()
    await click(button('添加快捷方式'))
    await enter('快捷方式名称', '保留名称')
    await enter('快捷方式网址', 'example.com')
    failedStorageKey = SHORTCUTS
    await submit('[role="dialog"][aria-label="添加快捷方式"]')
    assert.ok(document.querySelector('[role="dialog"][aria-label="添加快捷方式"]'))
    assert.equal((select('input[aria-label="快捷方式名称"]') as HTMLInputElement).value, '保留名称')
    assert.equal((select('input[aria-label="快捷方式网址"]') as HTMLInputElement).value, 'example.com')
    assert.match(document.body.textContent ?? '', /保存失败/)
    assert.equal(JSON.parse(storage.get(SHORTCUTS)!).length, 1, 'failed writes preserve the existing shortcuts')
    failedStorageKey = null
    await submit('[role="dialog"][aria-label="添加快捷方式"]')
    assert.equal(document.querySelector('[role="dialog"][aria-label="添加快捷方式"]'), null)
    assert.equal(JSON.parse(storage.get(SHORTCUTS)!)[1].url, 'https://example.com/')
    await click(button('Linux.do'))
    failedStorageKey = MARKS
    await menu('添加书签')
    assert.equal(storage.has(MARKS), false, 'bookmark write failures cannot report a saved bookmark')
    assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /保存失败/)
    failedStorageKey = null
    await menu('添加书签')
    assert.equal(JSON.parse(storage.get(MARKS)!).length, 1)
    await mount(true)
    await click(button('书签'))
    assert.ok(button('打开：Linux.do'), 'bookmarks are restored after the browser remounts')
    assert.ok(document.body.textContent?.includes('linux.do'))
    assert.ok(document.querySelector('[title="https://linux.do/"]'))

    await mount()
    await click(button('Linux.do'))
    const firstTab = current.tabId!
    await observe(firstTab, 'https://linux.do/', 'https://media.example.com/first.mp4')
    const player = await playFirst()
    assert.equal(player.getAttribute('data-src'), 'https://media.example.com/first.mp4')
    assert.equal(bounds.at(-1)?.visible, false)
    await visit('https://example.com/watch')
    assert.equal(document.querySelector('[data-test-player]'), null, 'successful address navigation exits the old page player')
    assert.equal(bounds.at(-1)?.visible, true)
    await observe(firstTab, 'https://example.com/watch', 'https://media.example.com/second.mp4')
    await playFirst()
    await click(button('标签页'))
    await click(button('新建标签页'))
    assert.equal(document.querySelector('[data-test-player]'), null, 'new blank tabs cannot inherit another tab player')
    assert.equal(current.url, 'about:blank')
    assert.equal(bounds.at(-1)?.visible, false)
    await visit('https://other.example/watch')
    const secondTab = current.tabId!
    await click(button('标签页'))
    await click(button('打开标签页：example.com'))
    assert.equal(current.tabId, firstTab)
    const resumed = await playFirst()
    const ownedResources = resumed.getAttribute('data-resources')
    await observe(secondTab, 'https://other.example/watch', 'https://media.example.com/other.mp4')
    assert.equal(select('[data-test-player]').getAttribute('data-resources'), ownedResources, 'background tab media cannot replace a playing tab resource list')
    await click(button('标签页'))
    await click(button('打开标签页：other.example'))
    assert.equal(current.tabId, secondTab)
    assert.equal(document.querySelector('[data-test-player]'), null, 'tab selection exits the previous tab player')
    assert.equal(bounds.at(-1)?.visible, true)

    console.log('Browser workspace lifecycle and product flow iteration ' + iteration + ': OK')
  }

  await mount()
  await visit()
  await menu('浏览设置')
  await click(button('桌面版网页'))
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1')!).userAgentMode, 'desktop', 'UA choice persists after native application succeeds')
  assert.equal(appliedSettings.at(-1)?.userAgentMode, 'desktop')
  failedStorageKey = 'newsnook:browser:preferences:v1'
  const beforeFailedSetting = storage.get(failedStorageKey)
  await click(button('JavaScript'))
  assert.equal(storage.get(failedStorageKey), beforeFailedSetting, 'failed settings persistence retains prior preferences')
  assert.equal(appliedSettings.at(-1)?.javaScriptEnabled, true, 'failed persistence rolls native settings back')
  failedStorageKey = null
  await back()
  await menu('桌面网页')
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1')!).userAgentMode, 'system', 'desktop shortcut updates the same persisted UA setting')
  await menu('桌面网页')
  assert.equal(appliedSettings.at(-1)?.userAgentMode, 'desktop')
  await menu('页内查找')
  assert.ok(document.querySelector('[aria-label="在网页中查找"]'))
  assert.equal(bounds.at(-1)?.visible, true, 'find mode leaves the actual webpage visible')
  await enter('页内查找', '讨论')
  await act(async () => {await new Promise(resolve => setTimeout(resolve, 170))})
  assert.equal(findCalls.at(-1), '讨论')
  assert.equal(button('下一处').hasAttribute('disabled'), false)
  await back()
  assert.equal(document.querySelector('[aria-label="在网页中查找"]'), null, 'back closes only the find toolbar')
  const pendingScan = deferred()
  scanGate = pendingScan
  await menu('看图模式')
  assert.equal(bounds.at(-1)?.visible, false)
  await back()
  await act(async () => pendingScan.resolve())
  assert.equal(document.querySelector('[aria-label="看图模式"]'), null, 'late image scans cannot reopen a closed panel')
  assert.ok(imageCancels.length > 0, 'closing image mode cancels native image work')
  await menu('浏览设置')
  const confirmedSite = current.url!
  await click(button('清除当前站点数据'))
  await act(async () => {changeUrl('https://redirect.example/after-confirm'); emitNavigation('end')})
  await click(button('清除数据'))
  assert.equal(clearedSites.at(-1), confirmedSite, 'a delayed confirmation only clears the site named when the dialog opened')
  await back()
  const normalUrlBeforePrivate = current.url
  await menu('隐私模式')
  assert.equal(privateLaunches, 0)
  assert.equal(JSON.parse(storage.get('newsnook:browser:preferences:v1')!).privateMode, true)
  assert.equal(current.url, normalUrlBeforePrivate, 'the recording preference preserves the current page')
  console.log('Browser settings, live find toolbar, image cancellation and persistent privacy: OK')

  await mount(false, undefined, false, true)
  const beforePrivateVisit = [...storage.entries()]
  await visit('https://private.example/account?private_marker=never-persist')
  assert.deepEqual([...storage.entries()], beforePrivateVisit, 'private navigation never writes browsing history or any other storage key')
  await click(button('网页工具'))
  assert.ok(button('添加书签'), 'explicit bookmark actions remain available while automatic recording is disabled')
  await back()
  await menu('页内查找')
  assert.ok(document.querySelector('[aria-label="在网页中查找"] [aria-label="隐私模式"]'), 'private indicator remains visible in find mode')
  await act(async () => {changeUrl('https://private.example/next'); emitNavigation('end')})
  assert.equal(document.querySelector('[aria-label="在网页中查找"]'), null, 'navigation closes a query whose native results were invalidated')
  await click(button('主页'))
  assert.equal(document.body.textContent?.includes('private.example'), false, 'private visits do not appear in recently visited sites')
  console.log('Private browser: navigation, bookmarks and recent-site storage boundary OK')

  await mount()
  await visit('https://example.com/article')
  const foregroundTabId = current.tabId!
  await act(async () => {
    tabList.push({index: 1, id: nextTabId++, title: '后台资料', url: 'https://reference.example/guide', active: false, loading: true})
    emitNavigation('state')
    await Promise.resolve()
  })
  const tabCountBadge = button('标签页').querySelector('[data-tab-count-motion]')
  assert.equal(tabCountBadge?.getAttribute('data-tab-count-motion'), 'increase', 'adding a tab gives the count a directional increase motion')
  assert.equal(current.tabId, foregroundTabId, 'background feedback cannot switch the visible page')
  assert.equal(document.querySelector('.browser-tab-feedback'), null, 'background open removes noisy feedback toast')
  await act(async () => {
    tabList.pop()
    emitNavigation('state')
    await Promise.resolve()
  })
  assert.equal(button('标签页').querySelector('[data-tab-count-motion]')?.getAttribute('data-tab-count-motion'), 'decrease',
    'closing a tab gives the count a distinct decrease motion')
  console.log('Browser tab feedback: custom background notice and directional count motion OK')

  const recovery: BrowserRecoverySession = { activeIndex: 1, tabs: [
    { url: 'https://linux.do/t/retained', title: '保留的讨论', desktop: false },
    { url: 'https://example.com/account?view=retained', title: '保留的当前页', desktop: true },
    { url: 'about:blank', title: '主页', desktop: false },
  ] }
  await mount(false, recovery, true)
  assert.equal(openCalls.length, 1, 'StrictMode restores one native browser session')
  assert.deepEqual(openCalls[0].recoverySession, recovery)
  assert.equal(openCalls[0].url, recovery.tabs[1].url)
  assert.equal(openCalls[0].visible, false)
  assert.equal(openCalls[0].embedded, true)
  assert.ok(Array.isArray(openCalls[0].scripts), 'recovery sends the current installed scripts')
  assert.deepEqual(Object.keys(openCalls[0].palette).sort(), ['accent', 'ink', 'muted', 'outline', 'paper', 'surface'])
  assert.equal(current.url, recovery.tabs[1].url)
  assert.equal(current.title, recovery.tabs[1].title)
  assert.equal(current.desktop, true)
  assert.equal(current.error, RECOVERY_ERROR)
  assert.equal(tabList.length, 3)
  assert.match(document.body.textContent ?? '', /网页进程已恢复，请重新加载此页/)
  assert.equal(bounds.at(-1)?.visible, false, 'recovered error pages leave native content hidden')
  assert.equal(commands.length, 0, 'restoration cannot automatically reload or navigate a recovered page')
  assert.equal(storage.has(HISTORY), false, 'the recovery snapshot is not written to visit history')
  assert.equal([...storage.values()].some(value => value.includes('retained')), false,
    'recovered URLs and titles are never persisted by browser preference migrations')
  await click(button('标签页'))
  assert.ok(button('打开标签页：保留的讨论'))
  assert.ok(button('打开标签页：保留的当前页'))
  await click(button('打开标签页：保留的讨论'))
  assert.equal(current.url, recovery.tabs[0].url)
  assert.equal(current.error, RECOVERY_ERROR, 'switching a recovered tab does not resubmit its request')
  assert.equal(commands.length, 0)
  await click(button('重新加载'))
  assert.equal(commands.filter(command => command.action === 'reload').length, 1, 'only an explicit reload resumes the recovered page')
  assert.equal(current.error, null)
  assert.equal(bounds.at(-1)?.visible, true)

  await mount()
  const recoveryRead = deferred()
  nextRecoveryRead = recoveryRead
  recoverySnapshot = recovery
  await act(async () => root.render(<React.StrictMode><BrowserLauncher/></React.StrictMode>))
  assert.equal(recoveryReads, 1, 'the launcher takes the native snapshot only once despite StrictMode')
  assert.equal(openCalls.length, 0)
  await act(async () => root.render(null))
  await act(async () => recoveryRead.resolve())
  assert.equal(openCalls.length, 0, 'a late recovery read cannot open an unmounted launcher')
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null)
  const recoveryOpening = deferred()
  nextOpen = recoveryOpening
  await act(async () => root.render(<React.StrictMode><BrowserLauncher/></React.StrictMode>))
  assert.equal(recoveryReads, 1, 'the next live launcher reuses the one in-memory result')
  assert.equal(openCalls.length, 1)
  assert.deepEqual(openCalls[0].recoverySession, recovery)
  const closeCountBeforeRecoveryExit = closeCalls
  await menu('返回有所闻')
  assert.equal(closeCalls, closeCountBeforeRecoveryExit + 1, 'exit closes a recovery even before open acknowledges completion')
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null)
  const boundsBeforeRecoveryCompletes = bounds.length
  await act(async () => recoveryOpening.resolve())
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null, 'a late recovery acknowledgement cannot reopen the exited workspace')
  assert.equal(bounds.length, boundsBeforeRecoveryCompletes)
  await act(async () => { window.dispatchEvent(new window.Event('newsnook:open-browser')) })
  assert.ok(document.querySelector('.browser-start'), 'an ordinary entry after exit starts without replaying recovery')
  assert.equal(openCalls.length, 1)
  assert.equal(recoveryReads, 1)
  await click(button('Linux.do'))
  assert.equal(openCalls.length, 2)
  assert.equal(openCalls[1].recoverySession, undefined)
  await menu('返回有所闻')
  await act(async () => root.render(null))
  await act(async () => root.render(<React.StrictMode><BrowserLauncher/></React.StrictMode>))
  assert.equal(recoveryReads, 1)
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null, 'a consumed recovery is not offered again after launcher remount')

  const openCountBeforeExternal = openCalls.length
  await act(async () => { openBrowserWithUrl('https://example.com/external-target') })
  assert.ok(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), 'external url launches browser workspace')
  assert.equal(openCalls.length, openCountBeforeExternal + 1, 'external launch triggers native open')
  assert.equal(openCalls[openCalls.length - 1].url, 'https://example.com/external-target')

  const commandsBeforeHotOpen = commands.length
  await act(async () => { openBrowserWithUrl('https://example.com/hot-open') })
  const urlCommands = commands.slice(commandsBeforeHotOpen).filter(c => c.action === 'url')
  assert.equal(urlCommands.length, 1, 'hot open triggers native navigate')
  assert.equal(urlCommands[0].url, 'https://example.com/hot-open')

  await menu('返回有所闻')
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null)

  const readerUrl = 'https://example.com/article-link'
  await act(async () => {
    window.dispatchEvent(new window.CustomEvent(BROWSER_OPEN_EVENT, { detail: { url: readerUrl, returnToReader: true } }))
  })
  assert.equal(current.url, readerUrl)
  await act(async () => { current = { ...current, back: true }; emitNavigation('end') })
  await back()
  assert.equal(commands.at(-1)?.action, 'back', 'the reader entry still goes back through webpage history')
  assert.ok(document.querySelector('[aria-label="NewsNook 网页浏览器"]'))
  await act(async () => { current = { ...current, back: false }; emitNavigation('end') })
  const commandsBeforeReaderExit = commands.length
  await back()
  assert.ok(!document.querySelector('[aria-label="NewsNook 网页浏览器"]'), 'without webpage history, the first Back exits to the reader')
  assert.equal(commands.length, commandsBeforeReaderExit, 'reader exit skips navigation to the browser home')

  await act(async () => { openBrowserWithUrl(readerUrl) })
  await back()
  assert.equal(commands.at(-1)?.action, 'home', 'a standalone entry still returns to the browser home first')
  await back()

  await mount()
  await visit('https://example.com/toolbar-exit')
  const toolbarCloseBtn = select('[aria-label="浏览器控制"] button[aria-label="返回有所闻"]')
  assert.ok(toolbarCloseBtn, 'toolbar has direct 返回有所闻 shortcut button')
  const closeCallsBeforeToolbarExit = closeCalls
  await click(toolbarCloseBtn)
  assert.equal(closeCalls, closeCallsBeforeToolbarExit + 1, 'clicking the toolbar shortcut exits the browser')
  assert.equal(document.querySelector('[aria-label="NewsNook 网页浏览器"]'), null)

  // 连续拖拽会在一个刷新周期触发多次 ResizeObserver，原生桥接必须合并最新尺寸，
  // 且不能让未完成的 setBounds 积压过时的尺寸请求。
  const resizeCallbacks = new Set<ResizeObserverCallback>()
  class TestResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() { resizeCallbacks.add(this.callback) }
    disconnect() { resizeCallbacks.delete(this.callback) }
  }
  Object.assign(globalThis, { ResizeObserver: TestResizeObserver })
  Object.assign(window, { innerHeight: 900 })
  await mount()
  await click(button('Linux.do'))
  const resizingViewport = select('[data-browser-viewport]') as HTMLElement
  let top = 100
  Object.defineProperty(resizingViewport, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top, bottom: 800 }),
  })
  const sizeGate = deferred()
  boundsGate = sizeGate
  const beforeResize = bounds.length
  const fireResize = () => resizeCallbacks.forEach(callback => callback([], null as unknown as ResizeObserver))
  await act(async () => {
    top = 110; fireResize()
    top = 140; fireResize()
    top = 160; fireResize()
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  assert.equal(bounds.length, beforeResize + 1, '多个 ResizeObserver 通知每帧最多发送一次原生边界')
  assert.equal(bounds.at(-1)?.top, 160, '原生边界只取本帧最后的指针位置')
  await act(async () => {
    top = 200; fireResize()
    await new Promise(resolve => setTimeout(resolve, 20))
    top = 250; fireResize()
    await new Promise(resolve => setTimeout(resolve, 20))
  })
  assert.equal(bounds.length, beforeResize + 1, '尚未完成的原生调用不积压历史位置')
  boundsGate = null
  await act(async () => { sizeGate.resolve(); await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.equal(bounds.length, beforeResize + 2, '原生调用完成后仅发送一次最新等待尺寸')
  assert.equal(bounds.at(-1)?.top, 250)
  await act(async () => { fireResize(); await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.equal(bounds.length, beforeResize + 2, '未变化的像素边界无需重复发送')
  await mount()
  await visit('https://example.com/opener')
  const openerId = current.tabId!
  await act(async () => {
    const childId = nextTabId++
    tabList.push({index: tabList.length, id: childId, url: 'about:blank',
      title: '网页', active: true, loading: true, openerTabId: openerId})
    tabList.forEach(tab => {tab.active = tab.id === childId})
    current = {...blank(), url: 'about:blank', tabId: childId, openerTabId: openerId,
      openingPopup: true, loading: true}
    emitNavigation('state')
    await Promise.resolve()
  })
  assert.ok(document.body.textContent?.includes('正在打开新标签页'), 'a popup waiting for native transport must not show the start page')
  assert.ok(!document.querySelector('.browser-start'), 'blank popup is not a new user tab homepage')
  await act(async () => {
    current = {...current, openingPopup: false, loading: false}
    emitNavigation('state')
    await Promise.resolve()
  })
  await back()
  assert.equal(commands.at(-1)?.action, 'back', 'child popup at home must ask native browser to return to its opener')
  assert.equal(closeCalls, 0, 'child popup back must not exit entire browser')
  await act(async () => {
    current = {...current, url: 'https://example.com/unreachable', retrying: true, loading: true}
    emitNavigation('state')
    await Promise.resolve()
  })
  assert.ok(document.body.textContent?.includes('正在重新加载网页'), 'failed-page retry displays immediate busy feedback')
  assert.equal(document.querySelector('.browser-start'), null, 'retry never renders start page')
  console.log('Browser popup loading, opener back dispatch, and retry status OK')

  console.log('Browser native viewport resize: frame coalescing, in-flight dedupe and latest position OK')

  console.log('Browser external intent: cold launch, hot navigation and menu exit OK')
  console.log('Browser recovery: one-time launcher handoff, StrictMode, retained error tabs, manual reload and pending exit OK')
} finally {
  await act(async () => root.unmount())
  styleLoader.deregister()
  mock.restoreAll()
}
console.log('Browser workspace: overlays, pending navigation, blank tabs, downloads, confirmations, persistence and media ownership passed 3 iterations')
