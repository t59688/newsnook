import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import React, { act } from 'react'
import type { NewsSource } from '../src/sources/registry'
import type { Article } from '../src/lib/types'

const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
const data = new Map<string, string>()
let requests = 0
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size },
  },
  fetch: async () => { requests++; throw new Error('No network allowed') },
})
const { createRoot } = await import('react-dom/client')
const { useFeeds } = await import('../src/hooks/useFeeds')
const { ArticleRow } = await import('../src/components/ArticleItem')
const { loadCachedList, listCacheStats, LIST_CACHE_PREFIX, approxStoredBytes } = await import('../src/lib/storage')
const week = 7 * 86400000
const now = 1_800_000_000_000
const at = now - 1000
const originalNow = Date.now
Date.now = () => now
const ids = ['custom_first', 'custom_second']
const sources: NewsSource[] = ids.map(id => ({
  id, name: 'Feed', label: 'Feed', kind: 'feed', group: 'custom', enabled: true, url: 'https://fixture.invalid/feed',
}))
const automaticIds: string[] = []
function article(sourceId: string, n: number): Article {
  return {
    id: sourceId + ':' + n, title: 'Article ' + n, summary: 'Summary', publishedAt: now - n, hasRealDate: true,
    sourceId, sourceName: 'Feed', sourceLabel: 'Feed', sourceGroup: 'custom', originUrl: 'https://fixture.invalid/post/' + n,
  }
}
const [one, two] = [1, 2].map(i => article(ids[0], i))
const others = [3, 4, 5].map(i => article(ids[1], i))
const key = (id: string) => 'newsnook:' + LIST_CACHE_PREFIX + id
const healthy = JSON.stringify({ at, items: others })
data.set(key(ids[1]), healthy)
const read = () => loadCachedList(ids[0])
const seed = (value: unknown) => data.set(key(ids[0]), typeof value === 'string' ? value : JSON.stringify(value))
const paging = { page: 0, exhausted: false, sourceVersion: 'catalog-v4:', cursor: 'x0', nextUrl: '/posts?page=2' }
function Harness() {
  const feed = useFeeds(ids, undefined, sources, undefined, automaticIds)
  return <ul>{feed.articles.map(item => (
    <ArticleRow key={item.id} article={item} read={false} saved={false} variant="compact-card" onOpen={() => {}} />
  ))}</ul>
}
async function checkHome(expected: Article[]) {
  const host = document.getElementById('root')!
  const root = createRoot(host)
  try {
    await act(async () => { root.render(<Harness />) })
    const titles = Array.from(host.querySelectorAll('li.article-row-item .row-title'), node => node.textContent)
    assert.deepEqual(titles, [...expected, ...others].map(item => item.title))
  } finally {
    await act(async () => { root.unmount() })
  }
  assert.equal(data.get(key(ids[1])), healthy)
}
try {
  seed({ at, items: [one, two], paging })
  await checkHome([one, two])
  for (const value of [
    '{', null, [], { items: [one] }, { at: 'bad', items: [one] }, { at: null, items: [one] },
    '{"at":1e400,"items":[null]}', { at, items: 'bad' }, { at, items: null }, { at, items: {} },
    { at: 1e100, items: [one] }, { at, items: [{ ...one, publishedAt: 1e100 }] },
    { at, items: [null] }, { at, items: [{ ...one, title: {} }] }, { at, items: [{ ...one, summary: 23 }] },
  ]) {
    seed(value)
    const before = data.get(key(ids[0]))
    assert.equal(read(), null)
    await checkHome([])
    assert.equal(data.get(key(ids[0])), before, 'normal render must not clear corrupt caches')
    assert.equal(listCacheStats().count, 1)
    assert.equal(data.get(key(ids[1])), healthy)
  }
  seed({ at: now - week, items: [one] })
  assert.equal(read()?.cachedAt, now - week)
  seed({ at: now - week - 1, items: [one] })
  assert.equal(read(), null)
  assert.equal(data.has(key(ids[0])), false)

  const brokenOptional = { ...two, image: 4, audioUrl: false, videoUrl: [], neteaseDocId: {},
    contentType: 'text', feedBodyEvidence: 'legacy' }
  seed({ at, items: [one, null, { ...one, id: 2 }, brokenOptional], paging: { ...paging, cursor: {}, page: -1 } })
  assert.deepEqual(read(), { cachedAt: at, items: [one, two], paging: { exhausted: false, sourceVersion: paging.sourceVersion, nextUrl: paging.nextUrl } })
  await checkHome([one, two])
  assert.equal(listCacheStats().count, 2)
  assert.deepEqual(read()?.items, [one, two])

  const legacy = { ...one, sourceId: 'bbc-zh', sourceGroup: 'intl', contentType: 'video',
    image: '/img', audioUrl: '/audio', videoUrl: '/watch', neteaseDocId: 'id', feedBodyEvidence: 'structured' }
  seed({ at, items: [{ ...legacy, contentHtml: '<p>Old body</p>' }, null, two], paging })
  const originalMixed = data.get(key(ids[0]))
  assert.deepEqual(read(), { cachedAt: at, items: [legacy, two], paging })
  assert.equal(data.get(key(ids[0])), originalMixed)
  assert.equal(listCacheStats().count, 2)
  assert.deepEqual(read(), { cachedAt: at, items: [legacy, two], paging })
  assert.deepEqual(JSON.parse(data.get(key(ids[0]))!), { at, items: [legacy, two], paging })
  assert.equal(listCacheStats().bytes, ids.reduce((sum, id) => sum + approxStoredBytes(LIST_CACHE_PREFIX + id, data.get(key(id))!), 0))
  seed({ at, items: [one, two] })
  await checkHome([one, two])
  assert.equal(requests, 0)
  console.log('List cache recovery: valid, mixed, corrupt, expiry, legacy, stats, React Home and zero network passed')
} finally {
  Date.now = originalNow
}
