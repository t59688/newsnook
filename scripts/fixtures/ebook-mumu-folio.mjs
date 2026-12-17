
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

/** Drive the installed app's WebView. It uses actual touch input and the unmodified app. */
export async function withMuMuFolio(device,packageName,run){
  const pid=device('shell','pidof',packageName).trim().split(/\s+/)[0]
  assert.match(pid,/^\d+$/)
  const port=device('forward','tcp:0','localabstract:webview_devtools_remote_'+pid).trim()
  assert.match(port,/^\d+$/)
  let browser,cdp,page,initialTheme
  try{
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:10_000,noDefaults:true})
    page=browser.contexts().flatMap(context=>context.pages()).find(candidate=>/^https?:\/\/localhost/.test(candidate.url()))
    assert.ok(page,'The actual debug WebView has no page.')
    cdp=await page.context().newCDPSession(page)
    const touch=async locator=>{
      await locator.waitFor({state:'visible',timeout:15_000})
      await locator.scrollIntoViewIfNeeded()
      const box=await locator.boundingBox()
      assert.ok(box?.width&&box.height,'Folio control is not touchable')
      const point={x:box.x+box.width/2,y:box.y+box.height/2}
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    }
    initialTheme=await page.evaluate(()=>JSON.parse(localStorage.getItem('newsnook:preferences')||'{}').theme??'system')
    await run(page,touch)
  }finally{
    if(page&&initialTheme)await page.evaluate(async initial=>{
      const key='newsnook:preferences'
      const value=localStorage.getItem(key)
      if(!value)return
      const prefs=JSON.parse(value)
      if(prefs.theme===initial)return
      const next=JSON.stringify({...prefs,theme:initial})
      localStorage.setItem(key,next)
      await window.Capacitor.nativePromise('Preferences','set',{key,value:next})
      return true
    },initialTheme).then(changed=>changed?page.reload({waitUntil:'domcontentloaded'}):undefined).catch(()=>{})
    await cdp?.detach().catch(()=>{})
    await browser?.close().catch(()=>{})
    device('forward','--remove','tcp:'+port)
  }
}
