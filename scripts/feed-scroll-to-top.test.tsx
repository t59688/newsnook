/**
 * 品牌区点按回顶回归：必须滚真正承载 overflow 的滚动容器（listRef 只是内容壳，
 * 滚它是 no-op），且彩蛋连点计数照常触发。
 * 运行：npm run test:feed-scroll-top
 */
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
const { FeedScreen } = await import('../src/screens/FeedScreen')
const { SCROLL_SURFACE_ATTR } = await import('../src/lib/gestureStyles')

const root = createRoot(document.getElementById('root')!)
let brandTaps = 0

try {
  await act(async () => {
    root.render(
      React.createElement(FeedScreen, {
        title: '有所闻',
        caption: '',
        articles: [],
        statuses: [],
        refreshing: false,
        readIds: new Set(),
        laterIds: new Set(),
        showLead: false,
        onRefresh: async () => {},
        onOpen: () => {},
        onBrandTap: () => {
          brandTaps += 1
        },
      }),
    )
  })

  const scroller = document.querySelector(`[${SCROLL_SURFACE_ATTR}]`) as HTMLElement | null
  assert.ok(scroller, '应渲染列表滚动容器')
  scroller.scrollTop = 500
  assert.equal(scroller.scrollTop, 500, '前置条件：列表处于深处')

  const brand = document.querySelector('button[aria-label="有所闻 - 返回顶部"]')
  assert.ok(brand, '品牌区应提供回顶入口')
  await act(async () => {
    brand.dispatchEvent(new window.Event('click', { bubbles: true }))
  })

  assert.equal(scroller.scrollTop, 0, '点品牌区应把真正的滚动容器归零（不能滚内容壳）')
  assert.equal(brandTaps, 1, '彩蛋连点计数应照常触发')

  console.log('feed scroll-to-top: ok')
} finally {
  await act(async () => root.unmount())
}