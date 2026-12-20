import assert from 'node:assert/strict'
import { mock } from 'node:test'

let files: Record<string, string> = {}
mock.module('@capacitor/filesystem', { namedExports: {
  Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' },
  Filesystem: { readFile: async ({ path }: { path: string }) => ({ data: files[path.slice(-6, -5)] }) },
} })
function manifest(id: string, revision: number, updatedAt = 1) {
  return { version: 1, revision, updatedAt, presetId: 'fixture', planKey: 'test', perSourceLimit: 1,
    sources: {}, articles: { [id]: { sourceId: 'feed', bytes: 100, savedAt: 1,
      article: { id, title: id, sourceId: 'feed', sourceName: 's', sourceLabel: 's', originUrl: 'https://example.org/' } } } }
}
const old = manifest('old', 1)
const latest = manifest('latest', 2)
const cases = [
  [old, latest, 'latest'],
  [latest, old, 'latest'],
  [old, {...latest, sources: []}, 'old'],
  [old, 'broken-json', 'old'],
  [manifest('first', 2, 2), manifest('second', 2, 2), 'first'],
  [manifest('first', 2.9, 2), manifest('second', 2.1, 3), 'second'],
  [null, null, undefined],
] as const
for (const [index, [a,b, expected]] of cases.entries()) {
  files = { a: JSON.stringify(a), b: b === 'broken-json' ? '{' : JSON.stringify(b) }
  const store = await import('../src/features/prestore/store.ts?slot=' + index)
  const entries = Object.entries
  let enumerations = 0
  Object.entries = ((obj: object) => {
    const pairs = entries(obj)
    if (pairs.some(([,value]) => value?.article?.originUrl === 'https://example.org/')) enumerations++
    return pairs
  }) as typeof Object.entries
  try {
    const selected = await store.loadPrestoreManifest()
    assert.deepEqual(selected && Object.keys(selected.articles), expected ? [expected] : null)
    assert.equal(enumerations, expected ? 1 : 0, 'only the active valid generation materializes an article index')
  } finally { Object.entries = entries }
}
console.log('Prestore startup: 7 selection/materialization/fallback cases passed')
