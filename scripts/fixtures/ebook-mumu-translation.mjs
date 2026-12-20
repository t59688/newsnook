
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const endpoint='https://translation-fixture.invalid/v2/translate'
const prefsKey='newsnook:preferences'

/** Run real APK controls with only a local provider fixture, never alter the selected provider on disk. */
export async function withMuMuTranslationFixture(device,packageName,run){
  const pid=device('shell','pidof',packageName).trim().split(/\s+/)[0]
  assert.match(pid,/^\d+$/)
  const port=device('forward','tcp:0','localabstract:webview_devtools_remote_'+pid).trim()
  assert.match(port,/^\d+$/)
  let browser, cdp, script, page, before
  try{
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:10_000,noDefaults:true})
    page=browser.contexts().flatMap(context=>context.pages()).find(candidate=>/^https?:\/\/localhost/.test(candidate.url()))
    assert.ok(page,'The installed debug WebView was not exposed to DevTools.')
    cdp=await page.context().newCDPSession(page)
    await cdp.send('Page.enable')
    await page.waitForFunction(()=>typeof window.Capacitor?.nativePromise==='function')
    before=await page.evaluate(async key=>({local:localStorage.getItem(key),native:(await window.Capacitor.nativePromise('Preferences','get',{key})).value}),prefsKey)
    const mask=({endpoint,prefsKey})=>{
      const storage=window.localStorage
      window.__readerFixturePreferenceReads=0
      const getItem=Storage.prototype.getItem, setItem=Storage.prototype.setItem
      window.__readerFixtureRawGet=getItem
      Storage.prototype.getItem=function(key){
        const raw=getItem.call(this,key)
        if(this!==storage||key!==prefsKey)return raw
        window.__readerFixturePreferenceReads++
        const old=raw?JSON.parse(raw):{}
        return JSON.stringify({...old,translation:{...old.translation,provider:'deeplx',sourceLanguage:'auto',
          targetLanguage:'zh-Hans',translateFeed:false,cloud:{...old.translation?.cloud,deeplx:{apiKey:'',endpoint}}}})
      }
      Storage.prototype.setItem=function(key,value){
        if(this===storage&&key===prefsKey&&String(value).includes(endpoint))return
        return setItem.call(this,key,value)
      }
    }
    const guard=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+mask.toString()+')('+JSON.stringify({endpoint,prefsKey})+')'})
    script=guard.identifier
    await cdp.send('Page.reload',{ignoreCache:true})
    await page.waitForFunction(()=>typeof window.Capacitor?.nativePromise==='function'&&window.__readerFixturePreferenceReads>1,{}, {timeout:15_000})
    await page.evaluate(({endpoint,prefsKey})=>{
      const resolveText=text=>text==='Folio opening'?'山雾之上':text==='Folio arrival'?'黎明抵达':
        /^\d+\. The observatory/.test(text)?text.split('.')[0]+'．观测站在日出前开放。折好的地图指向雾上的山径。':
        text==='The last observation was entered at dawn.'?'最后一笔观测记录写于黎明。':
        text==='MuMu PDF third page'?'从第三页读起': '纸上译文：'+text
      const cap=window.Capacitor
      const native=cap.nativePromise
      window.__readerTranslationProof={requests:[],route:''}
      cap.nativePromise=function(plugin,method,options={}){
        if(plugin==='Preferences'&&method==='set'&&options.key===prefsKey&&String(options.value).includes(endpoint))return Promise.resolve()
        if(plugin==='CapacitorHttp'&&method==='post'){
          if(options.url!==endpoint)return Promise.reject(new Error('Only the synthetic translation endpoint is permitted during this fixture'))
          const data=typeof options.data==='string'?JSON.parse(options.data):options.data
          window.__readerTranslationProof.requests.push(data.text)
          window.__readerTranslationProof.route='CapacitorHttp'
          return Promise.resolve({status:200,data:{translations:data.text.map(text=>({text:resolveText(text)}))}})
        }
        return native.call(this,plugin,method,options)
      }
    },{endpoint,prefsKey})
    const touch=async locator=>{
      await locator.waitFor({state:'visible',timeout:12_000})
      await locator.scrollIntoViewIfNeeded()
      const box=await locator.boundingBox()
      assert.ok(box?.width&&box.height,'Translation control is not touchable')
      const point={x:box.x+box.width/2,y:box.y+box.height/2}
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    }
    try{await run(page,touch)}catch(err){
      const summary=await page.evaluate(()=>({requests:window.__readerTranslationProof?.requests.length,reads:window.__readerFixturePreferenceReads,reader:!!document.querySelector('.bk-reader'),status:document.querySelector('.bk-reader-translate')?.getAttribute('data-state'),sheet:document.querySelector('.bk-panel[open]')?.textContent?.slice(0,275)})).catch(()=>null)
      if(summary)console.log('Local fixture state: '+JSON.stringify(summary))
      throw err
    }
  }finally{
    if(cdp&&script){
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:script}).catch(()=>{})
      if(before)await page?.evaluate(async ({before,key,endpoint})=>{
        const cap=window.Capacitor
        const stored=await cap.nativePromise('Preferences','get',{key})
        if(stored.value?.includes(endpoint)){
          await cap.nativePromise('Preferences',before.native===null?'remove':'set',{key,value:before.native})
        }
        const getItem=window.__readerFixtureRawGet??Storage.prototype.getItem
        if(getItem.call(localStorage,key)?.includes(endpoint)){
          if(before.local===null)localStorage.removeItem(key)
          else localStorage.setItem(key,before.local)
        }
      },{before,key:prefsKey,endpoint}).catch(()=>{})
      await page?.reload({waitUntil:'domcontentloaded'}).catch(()=>{})
    }
    await cdp?.detach().catch(()=>{})
    await browser?.close().catch(()=>{})
    device('forward','--remove','tcp:'+port)
  }
}
