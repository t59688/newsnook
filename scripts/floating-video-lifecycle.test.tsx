import assert from 'node:assert/strict'
import React, { act, StrictMode } from 'react'
import { parseHTML } from 'linkedom'
import { waitForStage } from '../src/components/inkVideoPlayer/stageMotion'

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, MutationObserver: window.MutationObserver,
  React, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 0),
  cancelAnimationFrame: clearTimeout,
})
Object.assign(window, { innerWidth: 390, innerHeight: 844 })
let viewportProbes = 0
window.getComputedStyle = ((el: Element) => {
  if ((el as HTMLElement).style?.cssText.includes('--sat')) viewportProbes++
  return { overflow: 'visible', overflowY: 'visible', getPropertyValue: () => '0px' }
}) as typeof getComputedStyle
const createElement = document.createElement.bind(document)
let loads = 0
document.createElement = ((name: string, options?: ElementCreationOptions) => {
  const element = createElement(name, options)
  if (name === 'video') Object.assign(element, {
    currentTime: 0, duration: 120, paused: true, readyState: 1, ended: false,
    videoWidth: 1920, videoHeight: 1080, buffered: { length: 0 }, playbackRate: 1, defaultPlaybackRate: 1,
    canPlayType: () => '',
    load() { loads++; this.currentTime = 0; this.paused = true },
    async play() { this.paused = false; this.dispatchEvent(new window.Event('play')); this.dispatchEvent(new window.Event('playing')) },
    pause() { this.paused = true; this.dispatchEvent(new window.Event('pause')) },
  })
  return element
}) as typeof document.createElement

const { createRoot } = await import('react-dom/client')
const { Capacitor, registerPlugin } = await import('@capacitor/core')
let native = false
let releaseEntry: (() => void) | undefined
let entryGate: Promise<void> | undefined
let exitGate: Promise<void> | undefined
const fullCalls: boolean[] = []
const suppressionCalls: boolean[] = []
const floatingNativeBounds: Array<{visible: boolean; left?: number; top?: number; width?: number; height?: number}> = []
const orientationCalls: string[] = []
Object.assign(Capacitor, { isNativePlatform: () => native, getPlatform: () => native ? 'android' : 'web', isPluginAvailable: () => native })
const controlsMock = {
  async setVideoFullscreen({ active }: { active: boolean }) { fullCalls.push(active); await (active ? entryGate : exitGate) },
  async lockOrientation({ orientation }: { orientation: string }) { orientationCalls.push(orientation) }, async unlockOrientation() { orientationCalls.push('unlock') }, async clearBrightness() {},
  async getBattery() { return { level: 80, charging: false } },
  async getVolume() { return { value: 1 } }, async getBrightness() { return { value: 1 } },
}
registerPlugin('DeviceMediaControls', { android: () => controlsMock, web: () => controlsMock })
const mediaMock = {
  async preparePlayback() {}, async releasePlayback() {},
  async setLiveSurfaceSuppressed({ suppressed }: { suppressed: boolean }) { suppressionCalls.push(suppressed) },
}
registerPlugin('MediaSniffer', { android: () => mediaMock, web: () => mediaMock })
const browserMock = {
  async setFloatingVideoBounds(bounds: {visible: boolean; left?: number; top?: number; width?: number; height?: number}) {
    floatingNativeBounds.push(bounds)
  },
}
registerPlugin('NewsNookBrowser', { android: () => browserMock, web: () => browserMock })
const appMock = { async addListener() { return { async remove() {} } } }
registerPlugin('App', { android: () => appMock, web: () => appMock })
const { InkVideoPlayer } = await import('../src/components/InkVideoPlayer')
const { FloatingVideoProvider } = await import('../src/features/floatingVideo/FloatingVideoProvider')
const { hardwareBackLayerCount, dismissTopHardwareBackLayer } = await import('../src/lib/hardwareBackStack')
const root = createRoot(document.getElementById('root')!)
let oldErrors = 0
const src = 'https://example.com/floating.mp4'
async function render(show = true, title = '视频标题', extra = false) {
  await act(async () => { root.render(<StrictMode><FloatingVideoProvider>
    {show && <InkVideoPlayer src={src} title={title} onPlaybackError={() => oldErrors++} />}
    {extra && <InkVideoPlayer src="https://example.com/second.mp4" title="第二视频" resources={[{
      id: 'second', url: 'https://example.com/second.mp4', type: 'progressive', pageUrl: '', score: 100,
      videoTracks: [], audioTracks: [], subtitles: [], drm: false, drmKeySystems: [],
    }]} />}
    <button aria-label="页面操作">页面内容</button>
  </FloatingVideoProvider></StrictMode>) })
}
async function click(label: string) {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  assert.ok(button, `missing ${label}`)
  await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 0)) })
}
function video() { const v = document.querySelector('video'); assert.ok(v); return v }
try {
  await render()
  const original = video()
  const probesAtRest = viewportProbes
  await act(async () => { window.dispatchEvent(new window.Event('resize')) })
  const hiddenProbes = viewportProbes - probesAtRest
  await act(async () => { original.currentTime = 42; await original.play(); original.dispatchEvent(new window.Event('loadedmetadata')); original.dispatchEvent(new window.Event('canplay')); original.playbackRate = 1.5; original.dispatchEvent(new window.Event('ratechange')) })
  const count = loads
  await click('悬浮播放')
  assert.ok(document.querySelector('[data-floating-video-window]'))
  assert.equal(video(), original)
  assert.equal(original.currentTime, 42)
  assert.equal(original.playbackRate, 1.5)
  assert.equal(loads, count, 'presentation must not reload media')
  assert.equal(hardwareBackLayerCount(), 0, 'a floating window must not consume page back')
  const floating = document.querySelector<HTMLElement>('[data-floating-video-window]')!
  assert.equal(floating.querySelector('.floating-video-titlebar'), null, 'video must not lose 44px to a separate header')
  assert.ok(floating.querySelector('.floating-video-chrome'), 'drag and window actions overlay video')
  assert.equal(floating.querySelectorAll('.floating-video-actions button').length, 2, 'restore and close are the only floating corner actions')
  assert.ok(Math.abs(Number.parseFloat(floating.style.height) - Number.parseFloat(floating.style.width) * 9 / 16) < 0.01, 'frame follows media ratio')
  assert.ok(floating.querySelector('.floating-video-tip'), 'first floating playback offers a guide')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2750)) })
  assert.equal(floating.dataset.floatingChrome, 'hidden', 'controls fade away while video plays')
  assert.ok(floating.querySelector('[data-mini-progress]'), 'idle playback retains a passive progress track')
  const inactiveRange = floating.querySelector<HTMLInputElement>('input[type=range]')!
  const hiddenValue = inactiveRange.value
  await act(async () => {
    original.currentTime = 60
    original.dispatchEvent(new window.Event('timeupdate'))
  })
  assert.equal(floating.querySelector<HTMLElement>('[data-mini-progress] > span')!.style.width, '50%', 'mini progress stays live')
  assert.deepEqual([hiddenProbes, inactiveRange.value], [0, hiddenValue], 'hidden frames skip viewport probes; only the mini progress updates')
  await act(async () => { original.currentTime = 42; original.dispatchEvent(new window.Event('timeupdate')) })
  await act(async () => {
    const touch = new window.Event('pointerdown', { bubbles: true })
    Object.assign(touch, { pointerId: 111, button: 0, pointerType: 'mouse', clientX: 130, clientY: 220 })
    floating.dispatchEvent(touch)
  })
  assert.equal(floating.dataset.floatingChrome, 'shown', 'a touch reveals the mini-player controls')
  assert.equal(Number(inactiveRange.value), 42, 'reveal reads the latest playback sample')
  await click('恢复播放页')
  assert.equal(floating.querySelector('.floating-video-tip'), null, 'hiding the window must dismiss its guide')
  await click('悬浮播放')
  assert.equal(floating.querySelector('.floating-video-tip'), null, 'returning to floating mode must not pin a cancelled guide')
  const compactSurface = floating.querySelector<HTMLElement>('[data-video-gesture-surface]')!
  const captured = new Set<number>()
  Object.assign(compactSurface, {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: Number.parseFloat(floating.style.width),
      height: Number.parseFloat(floating.style.height) }),
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => captured.delete(id),
  })
  const compactChrome = floating.querySelector<HTMLElement>('.ink-video-bottom-chrome')!
  const beforeTapVisible = compactChrome.className.includes('opacity-100')
  const tap = async (id: number) => {
    await act(async () => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new window.Event(type, { bubbles: true })
        Object.assign(event, { pointerId: id, pointerType: 'touch', button: 0, clientX: 120, clientY: 40 })
        compactSurface.dispatchEvent(event)
      }
      const click = new window.Event('click', { bubbles: true })
      Object.assign(click, { detail: 1 })
      compactSurface.dispatchEvent(click)
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 385)) })
  }
  await tap(7)
  assert.equal(compactChrome.className.includes('opacity-100'), !beforeTapVisible, 'a real compact pointer tap toggles controls exactly once')
  assert.equal(floating.dataset.floatingChrome === 'shown', !beforeTapVisible, 'window actions cannot outlive the playback controls')
  await tap(8)
  assert.equal(compactChrome.className.includes('opacity-100'), beforeTapVisible, 'next tap restores previous control state without a duplicate click toggle')
  assert.equal(floating.dataset.floatingChrome === 'shown', beforeTapVisible, 'next tap restores both control layers together')
  const drag = floating.querySelector<HTMLElement>('[aria-label="移动悬浮窗口"]')!
  const left = Number.parseFloat(floating.style.left)
  await act(async () => { const event = new window.Event('keydown', { bubbles: true }); Object.assign(event, { key: 'ArrowLeft' }); drag.dispatchEvent(event); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(Number.parseFloat(floating.style.left), left - 8)
  const handle = floating.querySelector<HTMLElement>('[aria-label="调整悬浮窗口大小"]')!
  const width = Number.parseFloat(floating.style.width)
  await act(async () => { const event = new window.Event('keydown', { bubbles: true }); Object.assign(event, { key: 'ArrowRight' }); handle.dispatchEvent(event); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(Number.parseFloat(floating.style.width), width + 8)
  const pointer = async (target: HTMLElement, type: string, id: number, x: number, y: number, pointerType = 'mouse') => {
    await act(async () => { const event = new window.Event(type, { bubbles: true }); Object.assign(event, { pointerId: id, button: 0, pointerType, clientX: x, clientY: y }); target.dispatchEvent(event); await new Promise(resolve => setTimeout(resolve, 5)) })
  }
  const draggedLeft = Number.parseFloat(floating.style.left)
  await pointer(drag, 'pointerdown', 1, 100, 100)
  await pointer(drag, 'pointermove', 1, 85, 80)
  await pointer(drag, 'pointerup', 1, 85, 80)
  assert.equal(Number.parseFloat(floating.style.left), draggedLeft - 15)
  await pointer(drag, 'pointerdown', 2, 100, 100)
  await pointer(drag, 'pointercancel', 2, 100, 100)
  await pointer(drag, 'pointermove', 2, 180, 100)
  assert.equal(Number.parseFloat(floating.style.left), draggedLeft - 15, 'cancelled drag must not keep moving')
  const resizedWidth = Number.parseFloat(floating.style.width)
  await pointer(handle, 'pointerdown', 3, 100, 100)
  await pointer(handle, 'pointermove', 3, 130, 100)
  await pointer(handle, 'pointerup', 3, 130, 100)
  assert.equal(Number.parseFloat(floating.style.width), resizedWidth + 30)
  const pinchedWidth = Number.parseFloat(floating.style.width)
  await pointer(floating, 'pointerdown', 4, 100, 100, 'touch')
  await pointer(floating, 'pointerdown', 5, 200, 100, 'touch')
  await pointer(floating, 'pointermove', 5, 220, 100, 'touch')
  await pointer(floating, 'pointerup', 4, 100, 100, 'touch')
  await pointer(floating, 'pointerup', 5, 220, 100, 'touch')
  assert.equal(Number.parseFloat(floating.style.width), pinchedWidth * 1.2, 'two fingers resize the window')
  const savedWidth = floating.style.width
  await render(true, '更新标题')
  assert.equal(video(), original)
  await click('恢复播放页')
  assert.equal(document.querySelector('[data-floating-video-window]'), null)
  assert.equal(video(), original)
  await click('悬浮播放')
  assert.equal(document.querySelector<HTMLElement>('[data-floating-video-window]')!.style.width, savedWidth, 'window dimensions survive restore/float')
  await render(false)
  assert.equal(video(), original, 'page unmount must preserve the global runtime')
  assert.equal(original.paused, false)
  assert.equal(original.currentTime, 42)
  await click('恢复播放页')
  assert.ok(document.querySelector('[data-video-session-page]'))
  assert.equal(video(), original)
  await act(async () => { assert.equal(dismissTopHardwareBackLayer(), true); await Promise.resolve() })
  assert.ok(document.querySelector('[data-floating-video-window]'))
  await click('全屏')
  assert.ok(document.querySelector('[data-video-fullscreen="true"]'))
  const savedPosition = { left: floating.style.left, top: floating.style.top }
  await act(async () => { Object.assign(window, { innerWidth: 844, innerHeight: 390 }); window.dispatchEvent(new window.Event('resize')); await new Promise(resolve => setTimeout(resolve, 5)) })
  await act(async () => { assert.equal(dismissTopHardwareBackLayer(), true); await new Promise(resolve => setTimeout(resolve, 0)) })
  await act(async () => { Object.assign(window, { innerWidth: 390, innerHeight: 844 }); window.dispatchEvent(new window.Event('resize')); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(floating.style.left, savedPosition.left, 'fullscreen orientation must preserve window x')
  assert.equal(floating.style.top, savedPosition.top, 'fullscreen orientation must preserve window y')
  assert.equal(document.querySelector('[data-video-fullscreen="true"]'), null)
  assert.equal(video(), original)
  await render(false, '', true)
  assert.equal(document.querySelector('button[aria-label^="选择视频资源"]'), null, 'another inline player must not overlay a floating session with its FAB')
  const second = [...document.querySelectorAll('video')].find(v => v !== original)!
  await act(async () => second.play())
  assert.equal(original.paused, true, 'another explicit playback must pause the floating session')
  await act(async () => original.play())
  await act(async () => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new window.Event('visibilitychange')) })
  assert.equal(original.paused, true)
  await act(async () => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new window.Event('visibilitychange')) })
  assert.equal(original.paused, true, 'foreground must not resume automatically')
  await act(async () => original.play())
  assert.equal(original.paused, true, 'a WebView resume play event must not undo background pause')
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-floating-video-window] button[aria-label="播放"]')!.click(); await Promise.resolve() })
  assert.equal(original.paused, false, 'the user can explicitly resume after background pause')
  await act(async () => original.dispatchEvent(new window.Event('error')))
  assert.equal(oldErrors, 0, 'detached callbacks must not call the dead page')
  await click('关闭悬浮播放')
  assert.equal(original.isConnected, false)
  assert.equal(original.paused, true)
  assert.equal(document.querySelector('[data-floating-video-window]'), null)
  await render(false)
  assert.equal(document.querySelector('video'), null)
  assert.equal(hardwareBackLayerCount(), 0)
  await render(true)
  await act(async () => video().dispatchEvent(new window.Event('canplay')))
  await click('悬浮播放')
  const browserHost = document.querySelector<HTMLElement>('[data-video-session-host]')!
  const browserParent = browserHost.parentNode
  const browserRoot = browserHost.querySelector<HTMLDivElement>('[data-video-compact]')!
  let fullscreenElement: Element | null = null
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
  browserRoot.requestFullscreen = async () => { fullscreenElement = browserRoot; document.dispatchEvent(new window.Event('fullscreenchange')) }
  document.exitFullscreen = async () => { fullscreenElement = null; document.dispatchEvent(new window.Event('fullscreenchange')) }
  await click('全屏')
  assert.ok(browserHost.parentNode === browserParent, 'DOM fullscreen must not reparent its ancestor and trigger browser exit')
  assert.notEqual(browserHost.parentElement?.parentElement?.getAttribute('aria-hidden'), 'true', 'the retained fullscreen ancestor must remain accessible')
  await act(async () => { dismissTopHardwareBackLayer(); await new Promise(resolve => setTimeout(resolve, 0)) })
  await click('关闭悬浮播放')
  await render(false)
  native = true
  await render(true)
  await click('悬浮播放')
  assert.equal(suppressionCalls.at(-1), true, 'global video must suppress the native origin surface')
  const nativeFloat = document.querySelector<HTMLElement>('[data-floating-video-window]')!
  nativeFloat.getBoundingClientRect = () => {
    const left = Number.parseFloat(nativeFloat.style.left), top = Number.parseFloat(nativeFloat.style.top)
    const width = Number.parseFloat(nativeFloat.style.width), height = Number.parseFloat(nativeFloat.style.height)
    return {left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() { return this }}
  }
  const nativeDrag = nativeFloat.querySelector<HTMLElement>('[aria-label="移动悬浮窗口"]')!
  await act(async () => {
    const key = new window.Event('keydown', {bubbles: true})
    Object.assign(key, {key:'ArrowLeft'})
    nativeDrag.dispatchEvent(key)
    await new Promise(resolve => setTimeout(resolve, 12))
  })
  assert.equal(floatingNativeBounds.at(-1)?.visible, true, 'native browser receives the moving player cutout')
  assert.equal(floatingNativeBounds.at(-1)?.left, Number.parseFloat(nativeFloat.style.left), 'cutout follows frame position')
  assert.equal(floatingNativeBounds.at(-1)?.width, Number.parseFloat(nativeFloat.style.width), 'cutout uses player dimensions')
  await act(async () => { video().dispatchEvent(new window.Event('loadedmetadata')); video().dispatchEvent(new window.Event('canplay')) })
  entryGate = new Promise<void>(resolve => { releaseEntry = resolve })
  // Do not await the blocked native transition: close while entry is in flight.
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-floating-video-window] button[aria-label="全屏"]')!.click() })
  await click('关闭悬浮播放')
  await act(async () => { releaseEntry?.(); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(document.querySelector('[data-video-fullscreen="true"]'), null)
  assert.equal(document.querySelector('video'), null)
  assert.equal(fullCalls.at(-1), false, 'late native entry must be undone after close')
  assert.equal(suppressionCalls.at(-1), false)
  assert.equal(floatingNativeBounds.at(-1)?.visible, false, 'closing the float removes the native browser cutout')
  await render(false)
  await render(true)
  const rotations = orientationCalls.length
  await act(async () => { video().dispatchEvent(new window.Event('loadedmetadata')); video().dispatchEvent(new window.Event('canplay')) })
  entryGate = new Promise<void>(resolve => { releaseEntry = resolve })
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="切换横竖屏"]')!.click() })
  await render(false)
  await act(async () => { releaseEntry?.(); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(orientationCalls.length, rotations, 'closing during rotation entry must not acquire a late orientation lock')
  entryGate = undefined
  await render(true)
  await act(async () => { video().dispatchEvent(new window.Event('loadedmetadata')); video().dispatchEvent(new window.Event('canplay')) })
  await click('全屏')
  assert.equal(floatingNativeBounds.at(-1)?.visible, true, 'full-screen Ink Player remains above native browser')
  assert.equal(floatingNativeBounds.at(-1)?.width, window.innerWidth, 'native website cutout expands to the full screen during immersive playback')
  let releaseExit: (() => void) | undefined
  exitGate = new Promise<void>(resolve => { releaseExit = resolve })
  await render(false, '', true)
  await act(async () => { video().dispatchEvent(new window.Event('loadedmetadata')); video().dispatchEvent(new window.Event('canplay')) })
  const beforeNewEntry = fullCalls.length
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="全屏"]')!.click() })
  assert.equal(fullCalls.length, beforeNewEntry, 'the new native entry must await the old session teardown')
  await act(async () => { releaseExit?.(); await new Promise(resolve => setTimeout(resolve, 5)) })
  assert.equal(fullCalls.at(-1), true, 'late old cleanup must not clear the new fullscreen state')
  exitGate = undefined
  await render(false)
  for (const event of ['onfinish', 'oncancel'] as const) {
    const animation = {} as Animation
    const returned = waitForStage(animation)
    assert.equal(typeof animation[event], 'function')
    animation[event]!.call(animation, {} as AnimationPlaybackEvent)
    await returned
    assert.equal(animation.onfinish, null)
    assert.equal(animation.oncancel, null)
  }
  const control = React.createRef<import('../src/components/InkVideoPlayer').InkVideoPlayerControlHandle>()
  await act(async () => {
    root.render(<StrictMode><FloatingVideoProvider>
      <InkVideoPlayer src={src} animateFullscreen controlRef={control} mediaPageHost={false} />
    </FloatingVideoProvider></StrictMode>)
  })
  const stableVideo = video()
  const beforeRotation = loads
  const transitions: Keyframe[][] = []
  Object.assign(window, { matchMedia: () => ({ matches: false }) })
  Object.assign(document.querySelector('[data-video-stage]')!, {
    getBoundingClientRect: () => ({ left: 0, top: 64, width: 390, height: 220 }),
  })
  Object.assign(document.querySelector('[data-video-rotation]')!, {
    animate(frames: Keyframe[]) {
      transitions.push(frames)
      const animation = { cancel() {}, onfinish: null as (() => void) | null }
      queueMicrotask(() => animation.onfinish?.())
      return animation
    },
  })
  await act(async () => { await control.current!.enterFullscreen('landscape') })
  assert.equal(orientationCalls.at(-1), 'landscape', 'system gestures must follow the landscape Activity')
  assert.equal(document.querySelector('[data-video-rotation]')?.getAttribute('data-video-rotation'), '0')
  await act(async () => { await control.current!.enterFullscreen('portrait') })
  assert.equal(orientationCalls.at(-1), 'portrait')
  await click('退出全屏')
  assert.equal(orientationCalls.at(-1), 'unlock')
  assert.equal(transitions.length, 2, 'entry and exit both animate even after changing orientation')
  assert.doesNotMatch(String(transitions[0][1].transform), /rotate/)
  await act(async () => { await control.current!.enterFullscreen('portrait') })
  await click('退出全屏')
  assert.equal(transitions.length, 4, 'same-axis fullscreen must also animate in both directions')
  assert.doesNotMatch(String(transitions[2][1].transform), /rotate/)
  assert.deepEqual(transitions[3], [...transitions[2]].reverse(), 'exit returns to the original video bounds')
  assert.equal(video(), stableVideo)
  const { innerWidth, innerHeight } = window
  Object.assign(window, { innerWidth: 390, innerHeight: 844 })
  await act(async () => { await control.current!.enterFullscreen('landscape') })
  Object.assign(window, { innerWidth: 844, innerHeight: 390 })
  await click('退出全屏')
  assert.match(String(transitions[5][1].transform), /translate3d\(0px, 0px, 0\)/, 'avoid stale portrait coordinates on landscape exit')
  assert.equal(orientationCalls.at(-1), 'unlock')
  Object.assign(window, { innerWidth, innerHeight })
  assert.equal(video(), stableVideo)
  assert.equal(loads, beforeRotation, 'changing orientation must never reload the decoder')
  await render(false)
  native = false
  await render(false, '', true)
  await act(async () => video().dispatchEvent(new window.Event('canplay')))
  const resourceVideo = video()
  const resourceLoads = loads
  await click('选择视频资源，共 1 个')
  await act(async () => document.querySelector<HTMLButtonElement>('li button')!.click())
  assert.ok(document.querySelector('[data-video-session-page]'))
  assert.ok(video() === resourceVideo, 'opening the current resource page must preserve its runtime')
  assert.equal(loads, resourceLoads)
  await render(false)
  assert.ok(video() === resourceVideo, 'resource page survives its parent slot unmount')
} finally { await act(async () => root.unmount()) }
console.log('floating-video-lifecycle: ok')
