import assert from 'node:assert/strict'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'
import type { Article } from '../src/lib/types'

const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
const data = new Map<string, string>()
const idle = new Map<number, () => void>()
let idleId = 0
Object.assign(window, {
  requestIdleCallback: (callback: () => void) => { idle.set(++idleId, callback); return idleId },
  cancelIdleCallback: (id: number) => idle.delete(id),
})
Object.assign(globalThis, {
  window, document: window.document, Node: window.Node, Element: window.Element,
  HTMLElement: window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, String(value)),
    removeItem: (key: string) => data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size },
  },
})
const { createRoot } = await import('react-dom/client')
const { useLaterArticles } = await import('../src/hooks/useLaterArticles')
const { saveCachedBody, loadCachedBody, hasCachedBody, bodyCacheStats } = await import('../src/lib/bodyCache')
const { loadLaterArticles } = await import('../src/lib/storage')
let clock = 1_800_000_000_000
const realDateNow = Date.now
Date.now = () => ++clock
const article = (id: string): Article => ({
  id, title: id, summary: 'Summary', publishedAt: clock, hasRealDate: true,
  sourceId: 'test', sourceName: 'Test', sourceLabel: 'Test', sourceGroup: 'custom',
  originUrl: `https://example.org/${id}`, contentType: 'article',
})
const favorite = article('favorite')
const ordinary = article('ordinary')
const incoming = article('incoming')
const body = `<p>${'正文'.repeat(300_000)}</p>`
let later!: ReturnType<typeof useLaterArticles>
let notifications = 0
const notify = () => { notifications++ }
function Harness() {
  later = useLaterArticles(notify)
  return <button onClick={() => later.toggleLater(favorite)}>{later.later.length ? 'Unsave' : 'Save'}</button>
}
const root = createRoot(document.getElementById('root')!)
try {
  assert.equal(saveCachedBody(favorite, { html: body, bodySource: 'readability' }), true)
  assert.equal(saveCachedBody(ordinary, { html: body, bodySource: 'readability' }), true)
  await act(async () => root.render(<React.StrictMode><Harness /></React.StrictMode>))
  await act(async () => document.querySelector('button')!.dispatchEvent(new window.Event('click', { bubbles: true })))
  assert.deepEqual(later.later.map(item => item.id), [favorite.id])
  assert.ok(idle.size > 0, 'the explicit action completes while idle persistence is still queued')
  // No idle callback has run. A concurrent body write must evict the ordinary
  // article, even though the just-saved favorite is older and otherwise first in LRU.
  assert.equal(saveCachedBody(incoming, { html: body, bodySource: 'readability' }), true)
  assert.equal(hasCachedBody(favorite.id), true, 'an explicit save must protect its cached body before idle maintenance')
  assert.equal(hasCachedBody(ordinary.id), false, 'the unpinned body is the eviction candidate')
  assert.equal(loadCachedBody(favorite.id)?.html, body, 'the saved article remains readable offline')
  assert.equal(bodyCacheStats().pinned, 1)

  for (const callback of idle.values()) callback()
  idle.clear()
  assert.deepEqual(loadLaterArticles().map(item => item.id), [favorite.id], 'the existing local persistence contract is retained')

  await act(async () => later.removeLater(favorite.id))
  assert.deepEqual(later.later, [])
  assert.equal(bodyCacheStats().pinned, 0, 'removal releases a cached body immediately')
  assert.equal(notifications, 1)
  await act(async () => { later.toggleLater(favorite); later.toggleLater(favorite) })
  assert.deepEqual(later.later, [], 'same-turn toggles use the latest ref and cannot add duplicates')
  assert.equal(bodyCacheStats().pinned, 0)
  console.log('Later pinning: explicit save survives pre-idle eviction, persistence and immediate removal passed')
  const laterKey = 'newsnook:later-items'
  const readKey = 'newsnook:read'
  const { loadIdSet, loadIdSetSnapshot, loadLaterSnapshot, saveIdSet, saveLaterArticles, writeRestoredKeys } = await import('../src/lib/storage')
  const { collectBackup, captureSyncSafetySnapshot, parseBackup, restoreBackup, BACKUP_FORMAT } = await import('../src/lib/backup')
  const { syncBodyPins } = await import('../src/lib/bodyCache')
  const flush = () => {
    for (const callback of idle.values()) callback()
    idle.clear()
  }
  let mount = 0
  const relaunch = async () => {
    await act(async () => root.render(<React.StrictMode><Harness key={++mount} /></React.StrictMode>))
    flush()
  }
  flush()
  for (const raw of ['null', '{}', '"abc"', '[', '']) {
    data.set(readKey, raw)
    data.set(laterKey, raw)
    assert.deepEqual([...loadIdSet('read')], [])
    assert.deepEqual(loadLaterArticles(), [])
    await relaunch()
    assert.equal(later.laterReadable, false)
    await act(async () => { assert.equal(later.toggleLater(favorite), false) })
    flush()
    assert.deepEqual(later.later, [])
    assert.equal(data.get(laterKey), raw)
    assert.equal(data.get(readKey), raw)
    assert.throws(() => collectBackup())
    assert.ok(captureSyncSafetySnapshot().payload)
  }
  data.set(readKey, JSON.stringify(['first', null, 3, 'last', 'first']))
  const read = loadIdSetSnapshot('read')
  assert.deepEqual([...read.items], ['first', 'last'])
  assert.equal(read.complete, false)
  data.set(readKey, JSON.stringify(['first', null, 3, 'last', 'concurrent']))
  saveIdSet('read', new Set([...read.items, 'added']), read)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual([...loadIdSet('read')], ['first', 'last', 'concurrent', 'added'])
  assert.ok(JSON.parse(data.get(readKey)!).includes(null))
  assert.equal(loadIdSetSnapshot('read').complete, false)
  data.set(readKey, '[]')
  const broken = { id: incoming.id, title: false }
  const legacy = { id: 'legacy', title: 'Imported' }
  const mixed = JSON.stringify([favorite, null, broken, legacy, { ...ordinary, image: {}, summary: 3, publishedAt: 1e99 }])
  data.set(laterKey, mixed)
  syncBodyPins(new Set([incoming.id]))
  const pins = () => JSON.parse(data.get('newsnook:body:index')!)
  await relaunch()
  assert.deepEqual(later.later.map(item => item.id), [favorite.id, legacy.id, ordinary.id])
  assert.equal(later.laterComplete, false)
  assert.equal(later.laterReadable, true)
  assert.equal(later.later[1].originUrl, '')
  assert.equal(later.later[2].image, undefined)
  assert.equal(later.later[2].summary, '')
  assert.equal(later.later[2].hasRealDate, false)
  assert.equal(data.get(laterKey), mixed)
  assert.throws(() => collectBackup())
  await act(async () => { later.removeLater(incoming.id) })
  flush()
  assert.equal(data.get(laterKey), mixed)
  const repair = () => syncBodyPins(new Set(later.later.map(item => item.id)), later.laterComplete)
  repair()
  assert.equal(pins()[incoming.id].pinned, true)
  assert.equal(pins()[favorite.id].pinned, true)
  await act(async () => { later.removeLater(favorite.id) })
  assert.equal(pins()[favorite.id].pinned, undefined)
  await relaunch()
  repair()
  assert.equal(later.laterComplete, false)
  assert.equal(pins()[incoming.id].pinned, true)
  assert.deepEqual(later.later.map(item => item.id), [legacy.id, ordinary.id])
  await act(async () => { later.toggleLater(favorite) })
  await relaunch()
  repair()
  assert.equal(pins()[incoming.id].pinned, true)
  assert.equal(pins()[favorite.id].pinned, true)
  assert.deepEqual(JSON.parse(data.get(laterKey)!), JSON.parse(mixed))
  data.set(laterKey, JSON.stringify([legacy]))
  assert.equal(collectBackup().data.laterItems?.[0]?.id, legacy.id)
  assert.equal(data.get(laterKey), JSON.stringify([legacy]))
  const large = [...Array.from({ length: 100 }, (_, i) => article(String(i))), broken, null]
  data.set(laterKey, JSON.stringify(large))
  await relaunch()
  await act(async () => { later.toggleLater(favorite) })
  await relaunch()
  assert.equal(later.later.length, 100)
  assert.deepEqual(JSON.parse(data.get(laterKey)!).slice(-2), [broken, null])
  saveLaterArticles([ordinary])
  saveIdSet('read', new Set(['stale']))
  await writeRestoredKeys([['later-items', [favorite]], ['read', ['restored']]])
  flush()
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual([...loadIdSet('read')], ['restored'])
  assert.equal(loadLaterSnapshot().complete, true)
  assert.deepEqual(loadLaterArticles(), [favorite])
  await relaunch()
  repair()
  assert.equal(pins()[incoming.id].pinned, undefined)
  assert.equal(pins()[favorite.id].pinned, true)
  // Delay the old App's maintenance and actions past a backup replacement,
  // before reload has had a chance to unmount the original React tree.
  const old = later
  const maintain = () => {
    if (old.isLaterCurrent()) syncBodyPins(new Set(old.later.map(item => item.id)), old.laterComplete)
  }
  syncBodyPins(new Set([incoming.id]))
  const replacement = writeRestoredKeys([['later-items', [incoming]]])
  maintain()
  await act(async () => {
    assert.equal(old.removeLater(favorite.id), false)
    assert.equal(old.toggleLater(ordinary), false)
  })
  assert.equal(pins()[incoming.id].pinned, true)
  assert.deepEqual(later.later, [favorite])
  await replacement
  flush()
  assert.deepEqual(loadLaterArticles(), [incoming])
  await relaunch()
  assert.equal(later.isLaterCurrent(), true)
  assert.deepEqual(later.later, [incoming])
  const invalid = parseBackup(JSON.stringify({
    format: BACKUP_FORMAT, version: 1,
    data: { laterItems: [legacy, null], readIds: ['old', false], enabledSources: ['demo'] },
  }))
  assert.deepEqual(invalid.data, { enabledSources: ['demo'] })
  const result = await restoreBackup(invalid, ['readIds', 'laterItems', 'enabledSources'])
  assert.deepEqual(result.restored, ['enabledSources'])
  assert.deepEqual(loadLaterArticles(), [incoming])
  assert.deepEqual([...loadIdSet('read')], ['restored'])
  const invalidMetadata = parseBackup(JSON.stringify({
    format: BACKUP_FORMAT, version: 1,
    data: { laterItems: [legacy, { ...favorite, sourceLabel: {} }], readIds: ['restored'] },
  }))
  assert.deepEqual(invalidMetadata.data, { readIds: ['restored'] })
  const loaded = parseBackup(JSON.stringify({
    format: BACKUP_FORMAT, version: 1,
    data: { laterItems: [legacy] },
  }))
  await restoreBackup(loaded, ['laterItems'])
  await relaunch()
  assert.deepEqual(later.later.map(item => item.id), [legacy.id])
  assert.equal(data.get(laterKey), JSON.stringify([legacy]))
  const oversized = Array.from({ length: 501 }, (_, i) => article(String(i)))
  data.set(readKey, JSON.stringify(oversized.map(item => item.id)))
  data.set(laterKey, JSON.stringify(oversized.slice(0, 101)))
  const allRead = loadIdSetSnapshot('read')
  saveIdSet('read', allRead.items, allRead)
  await relaunch()
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(loadIdSet('read').size, 501)
  assert.equal(loadLaterArticles().length, 101)
  console.log('Read/later recovery: non-destructive mount, partial edit/restart, legacy, unknown pins and restore passed')
} finally {
  await act(async () => root.unmount())
  Date.now = realDateNow
}
