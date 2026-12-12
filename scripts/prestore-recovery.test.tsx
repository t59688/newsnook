import assert from 'node:assert/strict'
import { mock } from 'node:test'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const cache = new Map<string, string>()
const idle = new Map<number, () => void>()
let idleId = 0
let frame = 0
Object.assign(window, {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestIdleCallback: (cb: () => void) => { idle.set(++idleId, cb); return idleId },
  cancelIdleCallback: (id: number) => idle.delete(id),
})
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, React, MutationObserver: window.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: () => ++frame, cancelAnimationFrame: () => {},
  IntersectionObserver: class { observe() {} disconnect() {} unobserve() {} },
  localStorage: {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => cache.set(key, value),
    removeItem: (key: string) => cache.delete(key),
    key: (index: number) => [...cache.keys()][index] ?? null,
    get length() { return cache.size },
  },
  fetch: () => { throw Error('No external requests in a local restore') },
})
const reads: string[] = []
const files = new Map<string, string>()
mock.module('@capacitor/filesystem', { namedExports: {
  Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' },
  Filesystem: { readFile: async ({ path }: { path: string }) => {
    reads.push(path)
    const data = files.get(path)
    if (data === undefined) throw Error('No synthetic file')
    return { data }
  } },
} })
const { loadCachedBody, listCachedArticles, hasCachedBody, withCachedBodyPreview } = await import('../src/lib/bodyCache')
const { FeedScreen } = await import('../src/screens/FeedScreen')
const { DEFAULT_TRANSLATION_PREFS } = await import('../src/features/translation/config')
const { createRoot } = await import('react-dom/client')
const { sortArticles } = await import('../src/lib/feedPagination')
const { sha1Hex } = await import('../src/lib/hash')
const cases = [
  { count: 60, mode: 'cards', patch: { image: 99 } },
  { count: 960, mode: 'classic', patch: { summary: { text: 'bad' } } },
  { count: 60, mode: 'classic', patch: { publishedAt: {}, hasRealDate: 'yes', sourceGroup: 3, audioUrl: 12, videoUrl: [], neteaseDocId: 42 } },
  { count: 960, mode: 'cards', patch: {}, fallback: true },
  { count: 60, mode: 'classic', patch: {} },
  { count: 0, mode: 'cards', patch: {} },
] as const
for (const [index, item] of cases.entries()) {
  files.clear(); reads.length = 0
  const sourceId = 'test'
  const rows = Array.from({ length: item.count }, (_, i) => ({
    id: 'cache-' + i, title: 'News row ' + i, sourceId, sourceName: 'Test', sourceLabel: 'News',
    sourceGroup: 'custom', summary: '', hasRealDate: true, publishedAt: 10000000 - i,
    originUrl: 'https://example.invalid/offline/' + i, ...(i === 0 ? item.patch : {}),
  }))
  const manifest = { version: 1, revision: 4, updatedAt: 1, presetId: 'test', planKey: 'feed',
    perSourceLimit: 100, sources: { test: { categoryId: 'mix', articleIds: rows.map(row => row.id) } },
    articles: Object.fromEntries(rows.map(article => [article.id, { sourceId, savedAt: 1, bytes: 3, article }])) }
  if (item.count) {
    files.set('prestore/v1/manifest-a.json', JSON.stringify(manifest))
    files.set('prestore/v1/manifest-b.json', 'fallback' in item ? '{' : JSON.stringify({ ...manifest, revision: 3, articles: {} }))
    files.set('prestore/v1/articles/' + sha1Hex(encodeURIComponent(rows[0].id)) + '.json',
      JSON.stringify({ version: 1, article: rows[0], html: '<p>Offline content</p>', bodySource: 'readability', savedAt: 1 }))
  }
  const before = [...files]
  const store: typeof import('../src/features/prestore/store') = await import('../src/features/prestore/store.ts?case=' + index)
  const snap = await store.loadPrestoreSnapshot()
  assert.deepEqual(reads, ['prestore/v1/manifest-a.json', 'prestore/v1/manifest-b.json'])
  assert.equal(snap.articles.length, item.count)
  assert.equal(snap.articleIds.size, item.count)
  assert.equal(snap.stats.bytes, item.count * 3)
  assert.deepEqual(snap.articles.map(row => row.id), rows.map(row => row.id))
  if (!Object.keys(item.patch).length) assert.deepEqual(snap.articles, rows)
  const root = createRoot(document.getElementById('root')!)
  const opened: string[] = []
  const props = {
    initialHomeMount: true, title: 'News', caption: '', statuses: [], refreshing: false,
    articles: sortArticles(snap.articles), showLead: true, homeFeedLayout: item.mode,
    readIds: new Set<string>(), laterIds: new Set<string>(), prestoredIds: snap.articleIds,
    onRefresh: async () => {}, onOpen: (article: { id: string }) => { opened.push(article.id) },
    translationPrefs: { ...DEFAULT_TRANSLATION_PREFS, translateFeed: false },
  }
  try {
    await act(async () => { root.render(<FeedScreen {...props} />) })
    const buttons = Array.from(document.querySelectorAll('li.article-row-item'))
    assert.equal(buttons.length, item.count > 64 ? 32 : item.count)
    for (const [i, el] of buttons.slice(0, 3).entries()) {
      const button = el.querySelector('button')!
      assert.ok(button.textContent?.includes(props.articles[i].title))
      await act(async () => { button.dispatchEvent(new window.Event('click', { bubbles: true })) })
      assert.equal(opened[i], props.articles[i].id)
    }
    if (item.count) {
      assert.equal(snap.articles[0].summary, '')
      assert.equal(snap.articles[0].image, undefined)
      assert.equal(snap.articles[0].sourceGroup, 'custom')
      if (index === 2) assert.equal(snap.articles[0].hasRealDate, false)
      const body = await store.loadPrestoredBody('cache-0')
      assert.equal(body?.html, '<p>Offline content</p>')
      assert.equal(body?.article.summary, '')
      assert.equal(body?.article.image, undefined)
      assert.equal((await store.claimPrestoredBody(snap.articles[0]))?.article.image, undefined)
      assert.equal((await store.loadPrestoreManifest())?.revision, 4)
    }
    assert.deepEqual([...files], before)
  } finally { await act(async () => { root.unmount() }) }
}


// Orphan claims and fallback title recovery require the original file identity.
const store = await import('../src/features/prestore/store')
const article = {
  id: 'legacy', title: '', sourceId: 'test', sourceName: 'Test', sourceLabel: '',
  sourceGroup: 'intl', summary: '', publishedAt: 1, hasRealDate: true,
  image: 'https://example.invalid/image.jpg', contentHtml: '<p>Legacy</p>', originUrl: '',
} as const
const entry = { sourceId: article.sourceId, article, bytes: 20, savedAt: 1 }
const { restoreDurableArticle } = await import('../src/lib/storage')
for (const group of ['cn', 'intl', 'tech', 'ai', 'special', 'custom']) {
  const good = { ...article, sourceGroup: group, audioUrl: 'https://example.invalid/a.mp3',
    contentType: 'video', videoUrl: 'https://example.invalid/v.mp4', neteaseDocId: 'doc', feedBodyEvidence: 'structured' }
  assert.deepEqual(restoreDurableArticle(good, article.id), good)
}
assert.equal(restoreDurableArticle({ ...article, contentHtml: 3 }, article.id)?.contentHtml, undefined)
assert.equal(restoreDurableArticle({ ...article, sourceGroup: 'toString' }, article.id)?.sourceGroup, 'custom')
files.set('prestore/v1/manifest-b.json', JSON.stringify({ version: 1, revision: 1, updatedAt: 1,
  planKey: 'feed', presetId: 'legacy', perSourceLimit: 1, sources: {},
  articles: { legacy: entry, wrong: entry, other: { ...entry, article: { ...article, id: 'other', sourceId: 'wrong' } } },
}))
assert.deepEqual((await store.loadPrestoreSnapshot()).articles, [article])
const file = 'prestore/v1/articles/' + sha1Hex(article.id) + '.json'
const key = 'newsnook:body:v1:' + article.id
const record = { version: 1, savedAt: 1, html: '<p>Body</p>', bodySource: 'readability' }
files.set(file, JSON.stringify({ ...record, article: { ...article, title: {} } }))
assert.deepEqual((await store.loadPrestoredBody(article.id))?.article, article)
assert.deepEqual((await store.claimPrestoredBody(article))?.article, article)
files.set(file, JSON.stringify({ ...record, article: { ...article, sourceId: 'other' } }))
assert.equal(await store.claimPrestoredBody(article), null)
const wrong = JSON.stringify({ ...record, article: { ...article, id: 'another' } })
files.set(file, wrong)
cache.set(key, wrong)
assert.equal(await store.loadPrestoredBody(article.id), null)
assert.equal(await store.claimPrestoredBody(article), null)
assert.equal(loadCachedBody(article.id), null)
assert.equal(hasCachedBody(article.id), false)
assert.deepEqual(listCachedArticles(), [])
assert.equal(withCachedBodyPreview({ ...article, image: undefined }).image, undefined)
assert.equal(cache.get(key), wrong)
assert.equal(files.get(file), wrong)
console.log('Prestore recovery: real Home buttons, legacy and healthy fields, missing caches and body identity passed')

