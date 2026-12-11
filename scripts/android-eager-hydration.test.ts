import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8')
assert.ok(/^import '.\/lib\/initialHydration'/m.test(main), 'entry must initiate restoration before App evaluation')
assert.ok(main.indexOf('./lib/initialHydration') < main.indexOf('./BootstrapRoot'))
const bootstrap = readFileSync(new URL('../src/BootstrapRoot.tsx', import.meta.url), 'utf8')
assert.match(bootstrap, /await initialHydration\(\)[\s\S]*?await migrateLegacyNativeSecretsOnce\(\)[\s\S]*?await hydrateRuntimeSecrets\(\)/)
let platform = 'android'
let reads = 0
let finish!: () => void
const state = {
  platform: () => platform,
  read: () => { reads++; return new Promise<void>(resolve => { finish = resolve }) },
}
Object.assign(globalThis, { __initialHydrationTest: state })
registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.includes('/initialHydration.ts')) {
      if (id === '@capacitor/core' || id === './startupPerf' || id === './storage') {
        return { url: 'file:///initial-boot-test.mjs', shortCircuit: true }
      }
    }
    return next(id, ctx)
  },
  load(url, ctx, next) {
    if (url === 'file:///initial-boot-test.mjs') return { format: 'module', shortCircuit: true,
      source: 'const s=globalThis.__initialHydrationTest;export const Capacitor={getPlatform:s.platform},hydrateNativeStorage=s.read,bootMark=()=>{};' }
    return next(url, ctx)
  },
})
for (platform of ['android', 'ios', 'web']) {
  reads = 0
  const { initialHydration } = await import('../src/lib/initialHydration.ts?' + platform)
  assert.equal(reads, platform === 'android' ? 1 : 0)
  const first = initialHydration()
  assert.equal(first, initialHydration(), 'StrictMode and BootstrapRoot share a single pending operation')
  let settled = false
  void first.then(() => { settled = true })
  await Promise.resolve()
  assert.equal(settled, false)
  assert.equal(reads, 1)
  finish()
  await first
  assert.equal(settled, true)
}
console.log('Android eager hydration: same pending read; iOS/web wait for bootstrap')
