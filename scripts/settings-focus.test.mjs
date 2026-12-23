import assert from 'node:assert/strict'
import { readdir, writeFile, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'vite'

// Use the declared Playwright dependency; env overrides support shared local runtimes.
const { chromium } = await import(process.env.NEWSNOOK_PLAYWRIGHT_MODULE || 'playwright')
const name = `__settings-focus-${process.pid}.html`
const prodName = `__settings-focus-prod-${process.pid}.html`
const fixture = resolve(name)
const prodFixture = resolve(prodName)
let server
let browser
try {
  const sampleHtml = (head) => `<!doctype html><html lang="zh-CN" data-theme="light" data-scheme="ink"><head>${head}</head><body>
    <div class="paper-settings-shell"><div class="paper-settings-shell-scroll space-y-5 p-5">
      <div id="frame" class="flex rounded-xl border border-haze focus-within:border-cinnabar"><input id="compound" class="outline-none" aria-label="组合输入框"></div>
      <div id="catalogFrame" class="flex rounded-2xl border border-haze focus-within:border-cinnabar/45"><input id="catalogInput" class="outline-none" aria-label="目录搜索"></div>
      <input id="presetInput" aria-label="场景快捷搜索" class="border-b-2 border-transparent outline-none focus:border-cinnabar-fg">
      <input id="bordered" aria-label="独立输入框" class="border border-haze focus:border-cinnabar focus:outline-none">
      <input id="schemeInput" aria-label="配色输入框" class="border border-haze outline-none focus-visible:border-cinnabar/70">
      <input id="plain" aria-label="默认焦点输入框">
      <button id="button">键盘操作</button>
    </div></div>
    <div class="browser-workspace p-5">
      <div class="browser-input-field"><input id="browserInput" aria-label="搜索或输入网址"></div>
      <input id="agentInput" class="agent-field" aria-label="代理输入框">
    </div></body></html>`
  await writeFile(fixture, sampleHtml(`<script type="module">import '/src/index.css'; import '/src/features/browser/browser.css'; import '/src/features/browser/agent/agent.css'; window.focusStylesReady=true;</script>`))
  const assets = await readdir(resolve('dist/assets'))
  const entryCss = assets.find((file) => /^(?:index|entry-client)-.*\.css$/.test(file))
  const browserCss = assets.find((file) => /^browser-.*\.css$/.test(file))
  const agentCss = assets.find((file) => /^agent-.*\.css$/.test(file))
  assert.ok(entryCss && browserCss && agentCss, 'run npm run build before verifying compiled production focus CSS')
  const prodHead = [entryCss, browserCss, agentCss]
    .map((file) => `<link rel="stylesheet" href="/dist/assets/${file}">`)
    .join('')
  await writeFile(prodFixture, sampleHtml(prodHead) + '<script>window.focusStylesReady=true</script>')
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({ headless: true, ...(process.env.NEWSNOOK_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NEWSNOOK_CHROMIUM_EXECUTABLE } : {}) })
  for (const [label, file] of [['dev', name], ['prod-unlayered', prodName]]) {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${file}`)
    await page.waitForFunction(() => window.focusStylesReady)
    const frameBefore = await page.locator('#frame').evaluate((element) => getComputedStyle(element).borderColor)
    await page.locator('#compound').focus()
    const compound = await page.locator('#compound').evaluate((element) => ({ outline: getComputedStyle(element).outlineStyle, focusVisible: element.matches(':focus-visible') }))
    assert.equal(compound.focusVisible, true, `${label}: #compound should match :focus-visible`)
    assert.equal(compound.outline, 'none', `${label}: a framed input must not gain a second rectangular focus outline`)
    assert.notEqual(await page.locator('#frame').evaluate((element) => getComputedStyle(element).borderColor), frameBefore, `${label}: the surrounding frame must still indicate focus`)
    for (const id of ['catalogInput', 'presetInput', 'bordered', 'schemeInput', 'browserInput', 'agentInput']) {
      await page.locator(`#${id}`).focus()
      assert.equal(await page.locator(`#${id}`).evaluate((element) => getComputedStyle(element).outlineStyle), 'none', `${label}: #${id} must not gain a double focus outline`)
    }
    await page.locator('#plain').focus()
    assert.equal(await page.locator('#plain').evaluate((element) => getComputedStyle(element).outlineStyle), 'solid', `${label}: ordinary inputs retain a visible focus outline`)
    await page.locator('#button').focus()
    assert.equal(await page.locator('#button').evaluate((element) => getComputedStyle(element).outlineStyle), 'solid', `${label}: keyboard button focus remains visible`)
    await page.close()
  }
  console.log('settings focus (dev + prod-unlayered): single composite frame, standalone border, browser/agent fields and keyboard focus passed')
} finally {
  await browser?.close()
  await server?.close()
  await unlink(fixture).catch(() => {})
  await unlink(prodFixture).catch(() => {})
}
