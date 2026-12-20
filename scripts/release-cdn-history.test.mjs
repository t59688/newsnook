import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('both CDN cleanup steps only run when the resolved release policy explicitly allows pruning', () => {
  const workflow = readFileSync(new URL('../.github/workflows/android-release.yml', import.meta.url), 'utf8')
  assert.ok(workflow.includes('NEWSNOOK_R2_KEEP_HISTORY_TAGS: ${{ vars.NEWSNOOK_R2_KEEP_HISTORY_TAGS }}'))
  assert.match(workflow, /Remove previous objects from this release channel\r?\n\s+if: steps\.release_contract\.outputs\.keep_cdn_history == 'false'/)
  assert.match(workflow, /Remove previous legacy stable root objects\r?\n\s+if: steps\.release_contract\.outputs\.track == 'stable' && steps\.release_contract\.outputs\.keep_cdn_history == 'false'/)
  assert.match(workflow, /node scripts\/release-cdn-history\.mjs verify "\$KEEP_R2_HISTORY"/)
})

test('CDN history opt-out is keyed to the exact approved tags and defaults to current lifecycle', async () => {
  const { keepsCdnHistory } = await import('./release-cdn-history.mjs')
  const tags = 'v1.9.5-beta.10, v1.9.5'
  assert.equal(keepsCdnHistory('v1.9.5-beta.10', tags), true)
  assert.equal(keepsCdnHistory('v1.9.5', tags), true)
  assert.equal(keepsCdnHistory('v1.9.5-beta.11', tags), false)
  assert.equal(keepsCdnHistory('v1.9.6', tags), false)
  assert.equal(keepsCdnHistory('v1.9.5', ''), false)
  assert.throws(() => keepsCdnHistory('v1.9.5', 'v1.9.5, v*'), /Invalid retained-history tag/)
  assert.throws(() => keepsCdnHistory('v1.9.5', 'vv1.9.5'), /Invalid retained-history tag/)
})

test('a retained historical key is permitted, while required aliases/APKs/deltas remain mandatory', async () => {
  const { verifyReleaseCdnObjects } = await import('./release-cdn-history.mjs')
  for (const track of ['beta', 'stable']) {
    const prefix = 'newsnook/' + track + '/'
    const apks = ['cloud.apk', 'local.apk', 'arm64.apk', 'arm32.apk', 'x86.apk', 'x64.apk']
    const flags = { prefix, apks, deltaIndex: { cloud: [{ fileName: 'current.nndelta' }], local: [] } }
    const current = [...apks, 'latest.json', 'latest-cloud.apk', 'latest-local.apk', 'deltas/current.nndelta'].map(name => ({ Key: prefix + name }))
    const archive = [{ Key: prefix + 'archived.apk' }, { Key: prefix + 'deltas/older.nndelta' }]
    assert.doesNotThrow(() => verifyReleaseCdnObjects({ ...flags, contents: current, keepHistory: false }))
    assert.doesNotThrow(() => verifyReleaseCdnObjects({ ...flags, contents: [...current, ...archive], keepHistory: true }))
    assert.throws(() => verifyReleaseCdnObjects({ ...flags, contents: [...current, ...archive], keepHistory: false }), /Unexpected CDN objects/)
    assert.throws(() => verifyReleaseCdnObjects({ ...flags, contents: [...current.slice(0, -1), ...archive], keepHistory: true }), /Missing CDN objects/)
    assert.throws(() => verifyReleaseCdnObjects({ ...flags, contents: [...current, { Key: 'newsnook/elsewhere/archived.apk' }], keepHistory: true }), /outside release channel/)
  }
})
test('a release with an approved manual body bypasses automatic GitHub notes', () => {
  const workflow = readFileSync(new URL('../.github/workflows/android-release.yml', import.meta.url), 'utf8')
  assert.ok(workflow.includes("generate_release_notes: ${{ steps.release_notes.outputs.generate == 'true' }}"))
  assert.ok(workflow.includes("This release requires approved release notes"))
})
