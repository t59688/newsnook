import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { parseHTML } from 'linkedom'

const { window } = parseHTML('<html><body></body></html>')
const later = 'newsnook:later-items'
const read = 'newsnook:read'
const native = new Map<string, string>()
const local = new Map<string, string>()
const idle: (() => void)[] = []
const failGet = new Set<string>()
let failMirror = false
let releaseRead: (() => void) | undefined
let delayRead = false
let transientRead = false
const sent: string[] = []
let release!: () => void
let barrier: Promise<void> | undefined
const flush = () => { while (idle.length) idle.shift()!() }
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
Object.assign(window, {
  requestIdleCallback: (cb: () => void) => idle.push(cb),
})
Object.assign(globalThis, {
  window, document: window.document,
  localStorage: {
    getItem(key: string) {
      if (key === read && transientRead) {
        transientRead = false
        throw Error('transient')
      }
      return local.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (key === later && failMirror) throw Error('quota')
      local.set(key, value)
    },
  },
})
mock.module('@capacitor/core', { namedExports: { Capacitor: { isNativePlatform: () => true } } })
mock.module('@capacitor/preferences', { namedExports: {
  Preferences: {
    keys: async () => ({ keys: [...native.keys()] }),
    async get({ key }: { key: string }) {
      if (failGet.has(key)) throw Error('unavailable')
      const value = native.get(key) ?? null
      if (delayRead && key === later) await new Promise<void>(resolve => { releaseRead = resolve })
      return { value }
    },
    async set({ key, value }: { key: string; value: string }) {
      sent.push(key)
      await barrier
      native.set(key, value)
    },
  },
} })
const {
  hydrateNativeStorage, loadIdSetSnapshot, loadLaterSnapshot, saveIdSet,
  saveLaterArticles, writeRestoredKeys, editPartialLater,
} = await import('../src/lib/storage')
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().complete, true)
assert.equal(loadIdSetSnapshot('read').complete, true)
const legacy = { id: 'demo', title: 'Imported' }
const exact = '[ { "title":"Imported", "id":"demo" } ]'
local.set(later, exact)
failGet.add(later)
await hydrateNativeStorage()
assert.equal(native.has(later), false)
failGet.clear()
for (const raw of ['[', '{}', '[null]', JSON.stringify([legacy, null]), JSON.stringify([{ ...legacy, image: 42 }]), JSON.stringify([{ ...legacy, contentHtml: 'local only' }])]) {
  local.set(later, raw)
  await hydrateNativeStorage()
  await settle()
  assert.equal(native.has(later), false)
  assert.equal(local.get(later), raw)
}
local.set(later, exact)
await hydrateNativeStorage()
await settle()
assert.equal(native.get(later), exact)
assert.equal(local.get(later), exact)
local.clear()
await hydrateNativeStorage()
assert.equal(local.get(later), exact)
assert.equal(loadLaterSnapshot().complete, false)
assert.deepEqual(sent, [later])

// Even a delayed successful empty response cannot reassert an older owner.
native.clear()
sent.length = 0
delayRead = true
const staleHydrate = hydrateNativeStorage()
await settle()
assert.ok(releaseRead)
const replaced = JSON.stringify([{ id: 'replacement', title: 'Replacement' }])
await writeRestoredKeys([['later-items', JSON.parse(replaced)]])
releaseRead()
await staleHydrate
await settle()
assert.deepEqual(sent, [later])
assert.equal(native.get(later), replaced)
assert.equal(local.get(later), replaced)
delayRead = false
sent.length = 0
local.clear()
native.clear()
native.set(read, JSON.stringify(['old']))
await hydrateNativeStorage()
transientRead = true
const incomplete = loadIdSetSnapshot('read')
assert.equal(incomplete.readable, false)
assert.equal(loadIdSetSnapshot('read').complete, true)
saveIdSet('read', new Set(['fresh']), incomplete)
await new Promise(resolve => setTimeout(resolve, 300))
assert.equal(local.get(read), JSON.stringify(['old']))
assert.equal(native.get(read), local.get(read))
assert.deepEqual(sent, [])
native.set(later, JSON.stringify([legacy, null]))
native.set(read, JSON.stringify(['known', null]))
failGet.add(later)
failGet.add(read)
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().readable, false)
assert.equal(loadIdSetSnapshot('read').complete, false)
assert.equal(editPartialLater(loadLaterSnapshot(), 'demo'), false)
saveIdSet('read', new Set(['new']), loadIdSetSnapshot('read'))
failGet.clear()
failMirror = true
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().readable, false)
failMirror = false
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().readable, true)
assert.equal(loadLaterSnapshot().complete, false)
flush()
assert.deepEqual(sent, [])
const initial = loadLaterSnapshot()
const initialRead = loadIdSetSnapshot('read')
const article = initial.items[0]
failMirror = true
assert.equal(editPartialLater(initial, 'demo'), false)
failMirror = false
assert.deepEqual(JSON.parse(local.get(later)!), [legacy, null])
assert.equal(editPartialLater(initial, 'demo'), true)
await settle()
assert.deepEqual(JSON.parse(native.get(later)!), [null])
local.clear()
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().complete, false)
assert.equal(editPartialLater(loadLaterSnapshot(), 'demo', article), true)
await settle()
assert.equal(native.get(later), local.get(later))
local.clear()
await hydrateNativeStorage()
assert.equal(loadLaterSnapshot().complete, false)
assert.deepEqual(loadLaterSnapshot().items, [article])

// Older native writes have started but not settled when backup replaces both.
sent.length = 0
barrier = new Promise<void>(resolve => { release = resolve })
assert.equal(editPartialLater(loadLaterSnapshot(), 'demo'), true)
saveIdSet('read', new Set(['known', 'new']), initialRead)
await new Promise(resolve => setTimeout(resolve, 300))
assert.deepEqual(sent, [later, read])
saveLaterArticles([article])
saveIdSet('read', new Set(['stale']))
const replacement = writeRestoredKeys([['later-items', []], ['read', ['restored']]])
flush()
await settle()
assert.deepEqual(sent, [later, read])
barrier = undefined
release()
await replacement
assert.deepEqual(sent, [later, read, later, read])
assert.equal(editPartialLater(initial, 'demo', article), false)
saveIdSet('read', new Set(['stale']), initialRead)
await new Promise(resolve => setTimeout(resolve, 300))
assert.equal(sent.length, 4)
assert.deepEqual(local, native)
local.clear()
await hydrateNativeStorage()
assert.deepEqual([...loadIdSetSnapshot('read').items], ['restored'])
assert.deepEqual(loadLaterSnapshot().items, [])
assert.equal(loadLaterSnapshot().complete, true)
console.log('Read/later mirrors: failed hydrate, quota, mixed restart and in-flight replacement passed')