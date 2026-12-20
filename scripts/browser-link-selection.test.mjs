// Test the exact APK asset in Chromium. No network, clipboard, native device or app session.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
const source=readFileSync('android/app/src/main/assets/browser-link-selection.js','utf8')
const browser=await chromium.launch({channel:'msedge'})
try {
  const page=await browser.newPage({viewport:{width:393,height:852},isMobile:true,deviceScaleFactor:2})
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><p>Ordinary text</p><a href="https://example.test/x"><b>Open</b> local sample tab<i hidden>hidden secret</i></a><p><a href="https://example.test/x">Different label same URL</a></p><a href="https://example.test/image"><img alt="not anchor text"></a>')
  const check=async(selector,expectedUrl)=>page.locator(selector).first().evaluate((el,{source,url})=>{
    const r=el.getBoundingClientRect(), v=window.visualViewport
    return (0,eval)(source)((r.left+r.width/2)/v.width,(r.top+r.height/2)/v.height,url)
  },{source,url:expectedUrl})
  assert.equal(await check('b','https://example.test/x'),'Open local sample tab')
  assert.equal(await check('p a','https://example.test/x'),'Different label same URL')
  assert.equal(await check('b','https://example.test/other'),null)
  assert.equal(await check('p','https://example.test/x'),null)
  console.log('APK asset: actual link hit and visible nested text, duplicate URL, hidden descendants, ordinary text, wrong URL: PASS')
} finally {await browser.close()}
