/**
 * 打赏卡片回归：渠道与文案渲染、占位码入包且被引用、关闭按钮与返回键层。
 * 运行：npm run test:support-sheet
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'

registerHooks({
  load(url, context, next) {
    if (/\.css$/.test(url)) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})

const { window } = parseHTML('<!doctype html><html><body></body></html>')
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
const { SupportSheet } = await import('../src/features/support/SupportSheet')
const {
  clearHardwareBackLayersForTests,
  dismissTopHardwareBackLayer,
  hardwareBackLayerCount,
} = await import('../src/lib/hardwareBackStack')

const root = createRoot(document.body)
let closeCount = 0

try {
  clearHardwareBackLayersForTests()

  await act(async () => {
    root.render(React.createElement(SupportSheet, { open: true, onClose: () => { closeCount += 1 } }))
  })

  // 1. 渠道与文案完整渲染
  const text = document.querySelector('[data-support-sheet]')?.textContent ?? ''
  for (const label of ['打赏', '支付宝', '微信', '微信公众号', 'GitHub', '若这款工具帮到你，请我喝杯茶。']) {
    assert.ok(text.includes(label), `打赏卡片应渲染「${label}」`)
  }

  // 2. 三枚二维码入包且被引用（占位码换真码时此断言仍成立）
  const imgs = [...document.querySelectorAll('[data-support-sheet] img')] as HTMLImageElement[]
  assert.equal(imgs.length, 3, '应渲染支付宝 / 微信 / 公众号三枚码')
  for (const src of ['/tip/alipay.svg', '/tip/wechat.svg', '/tip/official.svg']) {
    assert.ok(imgs.some((img) => img.getAttribute('src') === src), `应引用 ${src}`)
    readFileSync(new URL(`../public${src}`, import.meta.url), 'utf8')
  }

  // 3. 关闭按钮触发 onClose
  const close = document.querySelector('[data-support-sheet] button[aria-label="关闭"]')
  assert.ok(close, '应有关闭按钮')
  await act(async () => {
    close.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  assert.equal(closeCount, 1, '关闭按钮应触发 onClose')

  // 4. Android 返回键被卡片消费
  assert.equal(hardwareBackLayerCount(), 1, '打开时应注册返回键层')
  let consumed = false
  await act(async () => {
    consumed = dismissTopHardwareBackLayer()
  })
  assert.ok(consumed, '返回键应被打赏卡片消费')
  assert.equal(closeCount, 2)

  console.log('support sheet: ok')
} finally {
  await act(async () => root.unmount())
  clearHardwareBackLayersForTests()
}