import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const { scripts } = JSON.parse(read('package.json'))
assert.match(scripts.build, /vite build$/)
assert.equal(scripts['build:android-web'], 'npm run build -- --config vite.android.config.ts')
assert.match(scripts['android:sync'], /npm run build:android-web && .*sync android/)
for (const file of readdirSync(new URL('../.github/workflows/', import.meta.url))) {
  const workflow = read('.github/workflows/' + file)
  for (const match of workflow.matchAll(/run: npx cap sync android/g)) {
    // The preceding asset build must target the embedded WebView, not the PWA.
    const builds = [...workflow.slice(0, match.index).matchAll(/run: npm run (build[^\s]*)/g)]
    assert.equal(builds.at(-1)?.[1], 'build:android-web', file)
  }
}
console.log('Android sync uses the native asset pipeline; default web build is unchanged.')
