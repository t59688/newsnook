import assert from 'node:assert/strict'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  React,
  IS_REACT_ACT_ENVIRONMENT: true,
})
const media = { matches: false, addEventListener() {}, removeEventListener() {} }
Object.defineProperty(window, 'matchMedia', { configurable: true, value: (query: string) => ({ ...media, matches: query.includes('reduced-motion') }) })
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
const { mock } = await import('node:test')
const motion = await import('../src/lib/motion')
const effects:string[]=[]
mock.module('../src/lib/motion.ts',{namedExports:{...motion,
  revealItems:(node:HTMLElement, reduced:boolean)=>{if(node.querySelector('li.article-row-item'))effects.push('animate');return motion.revealItems(node,reduced)},
  markRevealedAll:(node:HTMLElement)=>{if(node.querySelector('li.article-row-item'))effects.push('instant');return motion.markRevealedAll(node)}
}})
const { FeedScreen } = await import('../src/screens/FeedScreen')
const { SCROLL_SURFACE_ATTR } = await import('../src/lib/gestureStyles')


const root = createRoot(document.getElementById('root')!)
const articles = Array.from({length: 960}, (_, i) => ({
  id: 'news-' + i, title: 'Article ' + i, sourceId: 'test', sourceName: 'Source',
  sourceLabel: 'News', sourceGroup: 'custom' as const, summary: '', publishedAt: Date.now() - i * 1000,
  hasRealDate: true, originUrl: 'https://example.test/' + i,
}))
const pendingIdle = new Map<number, () => void>()
let idleKey = 0
Object.assign(window, { requestIdleCallback: (cb: () => void) => {pendingIdle.set(++idleKey,cb);return idleKey}, cancelIdleCallback: (id: number) => pendingIdle.delete(id) })
const rows = () => Array.from(document.querySelectorAll('li.article-row-item'))
const { DEFAULT_TRANSLATION_PREFS } = await import('../src/features/translation/config')
let loadObservers = 0
let clicks = 0
Object.assign(globalThis, { IntersectionObserver: class {
  constructor() { loadObservers++ }
  observe() {} disconnect() {} unobserve() {}
} })
const props = {
  title: 'News', caption: '', articles, statuses: [], refreshing: false, showLead: false,
  readIds: new Set<string>(), laterIds: new Set<string>(), onRefresh: async () => {},
  onOpen: () => { clicks++ }, paginationState: 'available' as const, onLoadMore: () => {},
  initialHomeMount: true, translationPrefs: { ...DEFAULT_TRANSLATION_PREFS, translateFeed: false },
}
let key = 0
const render = async (overrides: Partial<React.ComponentProps<typeof FeedScreen>> = {}) =>
  act(async () => root.render(React.createElement(FeedScreen, { ...props, ...overrides, key })))
try {
  for(const mode of ['classic','cards'] as const){
    key++; effects.length=0;
    await render({homeFeedLayout:mode,categoryId:'all',articles:[]});
    assert.deepEqual(effects,[]);
    await render({homeFeedLayout:mode,categoryId:'all',articles:articles.slice(0,3)});
    assert.deepEqual(effects,['instant']);
    await render({homeFeedLayout:mode,categoryId:'all',articles:articles.slice(0,4)});
    assert.equal(effects.at(-1),'animate');
    await render({homeFeedLayout:mode,categoryId:'other',articles:articles.slice(4,7)});
    assert.equal(effects.at(-1),'animate');
  }
  key++; effects.length=0;
  await render({initialHomeMount:false, articles:articles.slice(0,3)});
  assert.deepEqual(effects,['animate']); loadObservers=0;
  key++;
  await render()
  console.log('Actual initial React article row count:', rows().length)
  assert.equal(rows().length, 32)
  assert.equal(loadObservers, 0, 'partial local tail cannot trigger a network page')
  await act(async () => rows()[0].querySelector('button')!.dispatchEvent(new window.Event('click', {bubbles: true})))
  assert.equal(clicks, 1, 'the first row is usable, not a skeleton')
  while (pendingIdle.size) {
    const [id, cb] = [...pendingIdle][0]; pendingIdle.delete(id)
    await act(async () => cb())
  }
  assert.equal(rows().length, articles.length)
  assert.equal(new Set(rows().map(row => row.textContent)).size, articles.length)
  assert.equal(loadObservers, 1, 'ordinary pagination attaches after all local rows')
  key++
  await render({homeFeedLayout:'cards', categoryId:'mix'})
  assert.equal(rows().length, 32)
  const scroller = document.querySelector('[data-scroll-surface]') as HTMLElement
  scroller.scrollTop = 600
  await act(async () => scroller.dispatchEvent(new window.Event('scroll', {bubbles:true})))
  await render({categoryId:'tech'})
  assert.equal(rows().length, 960)
  await render({categoryId:'mix'})
  assert.equal(scroller.scrollTop, 600)
  assert.equal(rows().length, 960, 'restored category never clamps a deep scroll to an initial prefix')
  key++
  await render()
  assert.equal(rows().length, 32)
  const end = new window.Event('keydown', {bubbles:true}); Object.assign(end, {key:'End'})
  await act(async () => document.querySelector('[data-scroll-surface]')!.dispatchEvent(end))
  assert.equal(rows().length, 960, 'native End navigation sees the full list')
  key++
  await render({initialHomeMount:false})
  assert.equal(rows().length, 960)
  console.log('Pass: immediate open, classic/cards, bounded expansion, restore, keyboard, pagination and ordinary entry')
} finally { await act(async () => root.unmount()) }
