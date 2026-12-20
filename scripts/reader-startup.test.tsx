import assert from 'node:assert/strict'
import { mock } from 'node:test'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'
import { Capacitor } from '@capacitor/core'
import { BROWSER_OPEN_EVENT, type BrowserOpenDetail } from '../src/features/browser/browserOpen'
import type { Article } from '../src/lib/types'
import type { PrestoredBody } from '../src/features/prestore/store'
import type { ResolvedBody } from '../src/lib/resolveBody/shared'
import { PUBLISHER_PREVIEW_RECHECK_MS } from '../src/lib/feedBodyEvidence'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
const data = new Map<string, string>()
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0
const requestFrame = (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId }
const cancelFrame = (id: number) => frames.delete(id)
Object.assign(window, {
  open: () => null,
  requestAnimationFrame: requestFrame, cancelAnimationFrame: cancelFrame,
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
})
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, HTMLImageElement: window.HTMLImageElement,
  HTMLAnchorElement: window.HTMLAnchorElement, MutationObserver: window.MutationObserver,
  React, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: requestFrame, cancelAnimationFrame: cancelFrame,
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, String(value)),
    removeItem: (key: string) => data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size },
  },
})
let localRead = deferred<PrestoredBody | null>()
let localReads = 0
let networkReads = 0
let networkRead = deferred<ResolvedBody>()
mock.module('../src/features/prestore/store.ts', { namedExports: {
  loadPrestoredBody: () => { localReads++; return localRead.promise },
} })
mock.module('../src/lib/resolveBody.ts', { namedExports: {
  resolveArticleBody: () => { networkReads++; return networkRead.promise },
  pageUserAgentForArticle: () => undefined,
} })
// Keep ReaderScreen and its body rendering real. Isolate optional audio/AI and
// device gesture services, which are unrelated to the local-first body restore.
mock.module('../src/components/AiSpeedReadPanel.tsx', { namedExports: { AiSpeedReadPanel: () => null } })
mock.module('../src/features/readAloud/useReadAloud.ts', { namedExports: {
  useReadAloud: () => ({ snapshot: { state: 'idle' }, isCurrentArticle: false }),
} })
const partial = { body: '', thinking: '', status: '' }
const externalBrowserOpen = mock.fn(async () => {})
mock.module('@capacitor/browser', { namedExports: { Browser: { open: externalBrowserOpen } } })
mock.module('../src/features/speedRead/useSpeedRead.ts', { namedExports: {
  useSpeedRead: () => ({ available: false, open: false, state: 'idle', markdown: '', closePanel() {},
    partialStore: { subscribe: () => () => {}, getSnapshot: () => partial } }),
} })
mock.module('../src/hooks/useNetworkStatus.ts', { namedExports: {
  useNetworkStatus: () => ({ online: true, connectionType: 'wifi' }),
} })
mock.module('../src/hooks/useReaderFontPinch.ts', { namedExports: {
  useReaderFontPinch: () => ({ hudLabel: null }),
} })
mock.module('../src/lib/volumePageTurn.ts', { namedExports: {
  setVolumePageTurnEnabled: async () => {}, addVolumePageTurnListener: async () => () => {},
} })
const { createRoot } = await import('react-dom/client')
const { ReaderScreen } = await import('../src/screens/ReaderScreen')
const { openContentLink } = await import('../src/features/browser/browserOpen')
const { StartupReadinessProvider } = await import('../src/components/StartupReadiness')
const { DEFAULT_PREFERENCES } = await import('../src/sources/preferences')
const { SHARE_PENDING_TITLE } = await import('../src/lib/shareLink')
const { loadCachedBody, saveCachedBody } = await import('../src/lib/bodyCache')
const article: Article = {
  id: 'startup-reader', title: 'Offline article', summary: 'Summary', publishedAt: 1, hasRealDate: true,
  sourceId: 'test', sourceName: 'Test', sourceLabel: 'Test', sourceGroup: 'custom',
  originUrl: 'https://example.org/offline', contentType: 'article',
}
const prestored = {
  article, html: '<p>Restored offline body is available. <a href="/source"><strong>Source</strong></a></p>', bodySource: 'readability', savedAt: 1,
} as PrestoredBody
let readyCalls = 0
const onReady = () => { readyCalls++ }
const noop = () => {}
const sources: [] = []
const root = createRoot(document.getElementById('root')!)
function surface(startupVisible = true, entry = article) {
  return <React.StrictMode><StartupReadinessProvider onReady={onReady}>
    {!startupVisible && <aside>Browser overlay controls</aside>}
    <ReaderScreen article={entry} saved={false} onClose={noop} onToggleLater={noop}
      onCacheChange={noop} translationPrefs={DEFAULT_PREFERENCES.translation}
      readAloudPrefs={DEFAULT_PREFERENCES.readAloud} customSources={sources} startupVisible={startupVisible}/>
  </StartupReadinessProvider></React.StrictMode>
}
async function frame() {
  const pending = [...frames.values()]
  frames.clear()
  await act(async () => pending.forEach(callback => callback(performance.now())))
}
async function reset() {
  await act(async () => root.render(null))
  data.clear()
  localRead = deferred<PrestoredBody | null>()
  networkRead = deferred<ResolvedBody>()
  localReads = networkReads = readyCalls = 0
}
try {
  await act(async () => root.render(surface()))
  await frame(); await frame()
  assert.equal(readyCalls, 0, 'a real Reader skeleton must wait for local persisted body restoration')
  assert.equal(networkReads, 0, 'local restoration is tried before any network extraction')
  await act(async () => localRead.resolve(prestored))
  assert.match(document.body.textContent ?? '', /Restored offline body is available/)
  await frame(); await frame()
  assert.equal(readyCalls, 1, 'the persisted body must be committed before the initial Reader frame is reported')
  assert.equal(networkReads, 0)

  const link = document.querySelector('.reader-prose a strong')!
  const browserRequests: BrowserOpenDetail[] = []
  window.addEventListener(BROWSER_OPEN_EVENT, (event: Event) => {
    browserRequests.push((event as CustomEvent<BrowserOpenDetail>).detail)
  })
  const platform = mock.method(Capacitor, 'getPlatform', () => 'android')
  const androidClick = new window.Event('click', { bubbles: true, cancelable: true })
  await act(async () => { link.dispatchEvent(androidClick) })
  assert.deepEqual(browserRequests, [{ url: 'https://example.org/source', returnToReader: true }], 'Android opens the article link in the NewsNook browser')
  assert.equal(androidClick.defaultPrevented, true)

  const more = document.querySelector('button[aria-label^="更多操作"]')!
  await act(async () => { more.dispatchEvent(new window.Event('click', { bubbles: true })) })
  const original = Array.from(document.querySelectorAll('[role="dialog"] button'))
    .find(button => button.textContent?.includes('在浏览器核对原文'))
  assert.ok(original)
  await act(async () => { original.dispatchEvent(new window.Event('click', { bubbles: true })) })
  assert.deepEqual(browserRequests.at(-1), { url: 'https://example.org/offline', returnToReader: true }, 'Android opens the original article in NewsNook')
  assert.equal(externalBrowserOpen.mock.callCount(), 0)
  platform.mock.restore()

  const webOpen = mock.method(window, 'open', () => null)
  const webClick = new window.Event('click', { bubbles: true, cancelable: true })
  await act(async () => { link.dispatchEvent(webClick) })
  assert.deepEqual(webOpen.mock.calls.map(call => call.arguments), [['https://example.org/source', '_blank', 'noopener,noreferrer']])
  assert.equal(webClick.defaultPrevented, true)
  webOpen.mock.restore()

  const android = mock.method(Capacitor, 'getPlatform', () => 'android')
  const photo = 'https://images.infzm.com/cms/cover.JPG'
  const illustrated = { ...article, image: photo }
  const photoHtml = `<figure><img src="/api/image?url=${encodeURIComponent(photo)}"><figcaption>配图说明</figcaption></figure><p>公开段落</p>`
  for (const bodySource of ['readability', 'publisher-preview'] as const) {
    await reset()
    assert.ok(saveCachedBody(illustrated, { html: photoHtml, bodySource }))
    await act(async () => root.render(surface(true, illustrated)))
    assert.ok(!document.querySelector('.editorial-reader-cover'), 'a cached inline hero must not be duplicated')
    assert.match(document.querySelector('.reader-prose')?.textContent ?? '', /配图说明/)
    assert.equal(localReads + networkReads, 0)
    if (bodySource === 'publisher-preview') {
      assert.match(document.body.textContent ?? '', /原站预览 · 离线缓存/)
    } else {
      assert.doesNotMatch(document.body.textContent ?? '', /原站预览/)
    }
    const label = bodySource === 'publisher-preview' ? '前往原站继续阅读' : '查看原文'
    const button = Array.from(document.querySelectorAll('.editorial-reader-main button')).find(el => el.textContent === label)
    assert.ok(button)
    const previousRequests = browserRequests.length
    await act(async () => { button.dispatchEvent(new window.Event('click', { bubbles: true })) })
    if (bodySource === 'publisher-preview') {
      assert.equal(externalBrowserOpen.mock.callCount(), 1, 'use the browser with the publisher session')
      assert.deepEqual(externalBrowserOpen.mock.calls[0].arguments, [{ url: article.originUrl }])
      assert.equal(browserRequests.length, previousRequests)
      assert.equal(openContentLink('javascript:alert(1)', { preferSystemBrowser: true }), false)
      assert.equal(openContentLink('https://name:secret@example.org', { preferSystemBrowser: true }), false)
      assert.equal(externalBrowserOpen.mock.callCount(), 1)
      externalBrowserOpen.mock.mockImplementationOnce(async () => { throw new Error('No Custom Tabs provider') })
      await act(async () => { button.dispatchEvent(new window.Event('click', { bubbles: true })) })
    }
    assert.equal(browserRequests.length, previousRequests + 1)
    assert.deepEqual(browserRequests.at(-1), { url: article.originUrl, returnToReader: true })
  }
  await reset()
  await act(async () => root.render(surface(true, { ...illustrated, image: 'https://images.infzm.com/cms/other.JPG' })))
  await act(async () => localRead.resolve({ ...prestored, html: photoHtml, bodySource: 'publisher-preview', savedAt: Date.now() }))
  assert.ok(document.querySelector('.editorial-reader-cover'), 'a distinct cover survives restoration')
  assert.match(document.body.textContent ?? '', /原站预览 · 离线缓存/)
  assert.equal(networkReads, 0)
  android.mock.restore()

  for (const [bodySource, title, action] of [
    ['publisher-login-preview', '登录后继续阅读', '前往原站登录'],
    ['publisher-paid-preview', '订阅或付费后阅读', '查看原站订阅方式'],
  ] as const) {
    await reset()
    assert.ok(saveCachedBody(illustrated, { html: photoHtml, bodySource }))
    await act(async () => root.render(surface(true, illustrated)))
    const prose = document.querySelector('.reader-prose')
    const notice = document.querySelector('aside[aria-labelledby="publisher-access-heading"]')
    assert.ok(prose && notice, 'restricted articles have a labeled footer notice')
    const readerOrder = Array.from(document.querySelectorAll('.reader-prose, aside[aria-labelledby="publisher-access-heading"]'))
    assert.ok(readerOrder.indexOf(prose) < readerOrder.indexOf(notice), 'notice comes after article body')
    assert.equal(notice.querySelector('h2')?.textContent, title)
    assert.equal(notice.querySelector('button')?.textContent, action)
    assert.match(document.body.textContent ?? '', /原站预览 · 离线缓存/)
    assert.equal(networkReads, 0)
  }

  for (const opened of [false, true]) {
    await reset()
    const savedAt = Date.now() - PUBLISHER_PREVIEW_RECHECK_MS - 1000
    const stored = { ...prestored, html: photoHtml, bodySource: 'publisher-login-preview' as const, savedAt }
    await act(async () => root.render(surface()))
    await act(async () => localRead.resolve(stored))
    assert.equal(networkReads, 1, 'recheck stale publisher preview once while keeping it readable')
    assert.match(document.querySelector('.reader-prose')?.textContent ?? '', /公开段落/)
    assert.match(document.body.textContent ?? '', /原站预览 · 离线缓存/)
    const contentHtml = photoHtml + '<p>原站新增公开段落。</p>'
    await act(async () => networkRead.resolve({ contentHtml, bodySource: opened ? 'readability' : 'publisher-paid-preview' }))
    assert.equal(networkReads, 1)
    const refreshed = loadCachedBody(article.id)
    assert.ok(refreshed && refreshed.savedAt > savedAt)
    if (opened) {
      assert.equal(refreshed.bodySource, 'readability')
      assert.doesNotMatch(document.body.textContent ?? '', /原站预览/)
      assert.match(document.querySelector('.reader-prose')?.textContent ?? '', /原站新增公开段落/)
    } else {
      assert.equal(refreshed.bodySource, 'publisher-paid-preview')
      assert.match(document.body.textContent ?? '', /订阅或付费后阅读/)
      assert.match(document.body.textContent ?? '', /原站预览 · 离线缓存/)
    }
  }

  await reset()
  await act(async () => root.render(surface()))
  await act(async () => localRead.resolve(null))
  assert.equal(networkReads, 1)
  await frame(); await frame()
  assert.equal(readyCalls, 1, 'a cache miss releases startup even while network extraction remains pending')

  await reset()
  await act(async () => root.render(surface()))
  await act(async () => localRead.reject(new Error('Local snapshot unavailable')))
  assert.equal(networkReads, 1, 'a failed local read falls back to normal extraction')
  await frame(); await frame()
  assert.equal(readyCalls, 1, 'local read failures cannot leave startup blocked')

  await reset()
  assert.equal(saveCachedBody(article, { html: '<p>Hot cached article body.</p>', bodySource: 'readability' }), true)
  await act(async () => root.render(surface()))
  assert.equal(localReads, 0, 'a synchronous cache hit skips the durable read')
  assert.match(document.body.textContent ?? '', /Hot cached article body/)
  await frame(); await frame()
  assert.equal(readyCalls, 1)

  const key = 'newsnook:body:v1:' + article.id
  for (const metadata of [undefined, null, { ...article, title: {}, image: 99 }]) {
    await reset()
    const raw = JSON.stringify({ ...prestored, article: metadata })
    data.set(key, raw)
    await act(async () => root.render(surface(true, { ...article, title: SHARE_PENDING_TITLE })))
    await frame(); await frame()
    assert.equal(readyCalls, 1)
    assert.equal(localReads + networkReads, 0)
    assert.match(document.body.textContent ?? '', /Restored offline body is available/)
    if (metadata === undefined) assert.equal(JSON.parse(data.get(key)!).article.id, article.id)
    else assert.equal(data.get(key), raw, 'invalid metadata must not trigger legacy backfill')
  }

  await reset()
  await act(async () => root.render(surface(false)))
  await frame(); await frame()
  assert.equal(readyCalls, 1, 'a browser covering Reader does not wait for the hidden local body')
  await act(async () => root.render(null))
  await act(async () => localRead.resolve(prestored))
  assert.equal(document.body.textContent, '', 'an unmounted Reader ignores a late persisted body')
  console.log('Reader startup: real local restore, cache hit, miss/error network fallback, coverage and cancellation passed')
} finally {
  await act(async () => root.unmount())
  mock.restoreAll()
}
