import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PREFERENCES, allRegisteredSources } from '../src/sources/preferences'
import { findSource, type NewsSource } from '../src/sources/registry'
import * as starter from '../src/features/siteCatalog/starterSelection'
import { CMS_STARTER_PRESETS, CMS_STARTERS, getCmsVideoCatalog } from '../src/sources/registry/cmsStarters'
import { cmsOfficialPlaybackUrl } from '../src/features/siteCatalog/curatedVideoCatalog'

test('only the two selected CMS domains are offered as fresh opt-ins', () => {
  const shelf = starter.buildCmsShelf([], [])
  assert.deepEqual(shelf.starters.map(item => [item.domain, item.state]), [
    ['qiyunzl.cn', 'off'],
    ['nnyy.in', 'off'],
    ['m.sunnafh.com', 'off'],
    ['gimytv.io', 'off'],
  ])
  assert.deepEqual(shelf.sources, [])
  const stored = local()
  stored.setItem(starter.CMS_STARTER_SELECTION_KEY, JSON.stringify(CMS_STARTERS.map(({ source }) => source.id)))
  assert.deepEqual(starter.readCmsStarterIds(stored), [], 'legacy choices do not enable new sites')
  for (const { source } of CMS_STARTER_PRESETS) {
    assert.equal(getCmsVideoCatalog(source), undefined, 'generic CMS data path is unchanged')
    assert.equal(cmsOfficialPlaybackUrl(source.id, new URL('/movie/sample-title', source.url).href), undefined,
      'new presets do not trigger the old original-site playback')
  }
})

function local() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('curated starters are opt-in, registered for article routing and excluded from the news feed', () => {
  assert.ok(CMS_STARTER_PRESETS.length >= 2)
  assert.equal(new Set(CMS_STARTER_PRESETS.map(site => site.source.id)).size, CMS_STARTER_PRESETS.length)
  const ids = starter.readCmsStarterIds(local())
  assert.deepEqual(ids, [])
  const shelf = starter.buildCmsShelf([], ids)
  assert.equal(shelf.sources.length, 0)
  assert.equal(shelf.starters.every(site => site.state === 'off'), true)
  for (const { source } of CMS_STARTER_PRESETS) {
    assert.equal(source.kind, 'web-catalog')
    assert.equal(source.enabled, false)
    assert.equal(source.workspaceOnly, true)
    assert.equal(new URL(source.url).protocol, 'https:')
    assert.ok(!allRegisteredSources(DEFAULT_PREFERENCES).some(candidate => candidate.id === source.id))
    assert.equal(findSource(source.id)?.url, source.url)
  }
})

test('switches persist as device-local opt-ins; switching off removes exactly one source', () => {
  const store = local()
  const [first,second] = CMS_STARTER_PRESETS.map(site => site.source.id)
  let ids = starter.updateCmsStarterIds(store, [], first, true)
  assert.deepEqual(ids, [first])
  ids = starter.updateCmsStarterIds(store, ids!, second, true)
  assert.deepEqual(starter.readCmsStarterIds(store), [first, second])
  assert.deepEqual(starter.buildCmsShelf([], ids!).sources.map(source => source.id), [first, second])
  ids = starter.updateCmsStarterIds(store, ids!, first, false)
  assert.deepEqual(starter.readCmsStarterIds(store), [second])
  assert.deepEqual(starter.buildCmsShelf([], ids!).sources.map(source => source.id), [second])
  assert.equal(starter.updateCmsStarterIds(store, ids!, 'not-curated', true), null)
  assert.deepEqual(starter.readCmsStarterIds(store), [second])
})

test('never overwrites user sites when a starter shares the same public catalog URL', () => {
  const [first, second] = CMS_STARTER_PRESETS.map(x => x.source)
  const custom: NewsSource = { ...first, workspaceOnly: false, id: 'custom_actual', name: '我的名字',
    url: first.url.replace(/\/$/, ''), isCustom: true, paused: true }
  const separate: NewsSource = { ...custom, id: 'custom_separate', url: custom.url + '/another-category' }
  const shelf = starter.buildCmsShelf([custom, separate], [first.id, second.id])
  assert.deepEqual(shelf.sources.map(s => s.id), [custom.id, separate.id, second.id])
  assert.equal(shelf.sources[0], custom)
  assert.equal(shelf.starters.find(item => item.id === first.id)?.state, 'custom')
})

test('invalid stored ids and a failed disk write are not shown as enabled', () => {
  const store = local()
  const first = CMS_STARTER_PRESETS[0].source.id
  store.setItem(starter.CMS_STARTER_SELECTION_KEY, JSON.stringify([first, first, { id: first }, 'obsolete']))
  assert.deepEqual(starter.readCmsStarterIds(store), [first])
  store.setItem(starter.CMS_STARTER_SELECTION_KEY, '{')
  assert.deepEqual(starter.readCmsStarterIds(store), [])
  assert.equal(starter.updateCmsStarterIds({ ...store, setItem() { throw new Error('quota') } }, [], first, true), null)
})
