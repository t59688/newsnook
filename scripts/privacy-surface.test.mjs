import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// The About page must link to public project resources, not to owner accounts,
// and APK/Web builds must not ship the retired QR codes as unreferenced assets.
for (const dir of ['public/tip', 'src/features/support']) {
  assert.ok(!existsSync(dir) || readdirSync(dir).length === 0, `retired personal assets cannot ship: ${dir}`)
}
for (const file of [
  'src/App.tsx',
  'src/components/DesktopSidebar.tsx',
  'src/components/NavDrawer.tsx',
  'src/screens/settings/AboutScreen.tsx',
  'src/features/browser/browserHistory.ts',
]) {
  assert.doesNotMatch(readFileSync(file, 'utf8'), /onOpenSupport|SupportSheet|supportOpen|wechatArticleUrl|打赏|支付宝|微信收款|微信公众号/)
}
if (process.argv.includes('--built')) {
  for (const dir of ['dist', 'android/app/src/main/assets/public']) {
    if (!existsSync(join(dir,'index.html'))) continue
    assert.ok(!existsSync(join(dir, 'tip')), `retired QR codes copied into ${dir}`)
    const assets=join(dir, 'assets')
    for (const name of existsSync(assets)?readdirSync(assets):[]) {
      if (!/\.js$/.test(name)) continue
      assert.doesNotMatch(readFileSync(join(assets,name),'utf8'), /\/tip\/(alipay|wxpay|gzh)\.|qr\.alipay\.com/)
    }
  }
}
console.log('Project privacy: no donation entry, owner account shortcut, payment URL or bundled QR asset.')
