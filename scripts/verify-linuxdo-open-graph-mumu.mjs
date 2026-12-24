import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync,writeFileSync } from 'node:fs'
import { resolve,join } from 'node:path'
import { build } from 'esbuild'
const [,,serial,outArg]=process.argv
if(!serial||!outArg)throw Error('Usage: verify-linuxdo-open-graph-mumu.mjs SERIAL OUTPUT_DIR')
const dir=resolve(outArg);mkdirSync(dir,{recursive:true})
const adb=(...args)=>execFileSync('adb',['-s',serial,...args],{encoding:'utf8',timeout:20000}).trim()
assert.equal(adb('shell','am','get-current-user'),'0')
const pid=adb('shell','pidof','com.aizeek.newsnook.debug')
const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
const wait=ms=>new Promise(r=>setTimeout(r,ms));let ws
try{
  const page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page'&&/^https?:\/\/localhost\//.test(p.url));assert.ok(page)
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej})
  const pending=new Map();let seq=0;ws.onmessage=e=>{const r=JSON.parse(e.data);if(r.id)pending.get(r.id)?.(r)}
  const send=(method,params={})=>new Promise((res,rej)=>{const id=++seq,t=setTimeout(()=>{pending.delete(id);rej(Error(method+' timeout'))},30000);pending.set(id,v=>{clearTimeout(t);pending.delete(id);v.error?rej(Error(v.error.message)):res(v.result)});ws.send(JSON.stringify({id,method,params}))})
  const ev=async expression=>{const v=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.exception?.description||v.exceptionDetails.text);return v.result.value}
  const until=async expr=>{for(let i=0;i<120;i++){const v=await ev(expr);if(v)return v;await wait(100)}throw Error('Not visible: '+expr)}
  const code=(await build({entryPoints:['scripts/fixtures/linuxdo-open-graph-mumu.tsx'],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',minify:true,target:'chrome100',define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{"PROD":true,"DEV":false,"MODE":"production"}'},loader:{'.css':'empty'}})).outputFiles[0].text
  await ev('window.disposeOGFixture?.();true');await ev(code+';true')
  await until("document.querySelectorAll('#newsnook-og-fixture .linuxdo-og-card').length===2")
  await until("document.querySelector('#newsnook-og-fixture .linuxdo-og-card img')?.naturalWidth>0")
  await until("window.ogCalls.includes('https://example.com/not-a-rich-preview')")
  const original=await ev("({theme:document.documentElement.dataset.theme,scheme:document.documentElement.dataset.scheme})")
  const check=async()=>await ev(`(()=>{const h=document.querySelector('#newsnook-og-fixture'),cards=[...h.querySelectorAll('.linuxdo-og-card')],sc=h.querySelector('.linuxdo-post-prose').getBoundingClientRect();return {viewport:innerWidth,sourceLinks:[...h.querySelectorAll('a[data-linuxdo-preview-anchor]')].map(a=>({url:a.getAttribute('href'),display:getComputedStyle(a).display})),cardData:cards.map(c=>{const r=c.getBoundingClientRect(),a=c.querySelector('[data-linuxdo-role=onebox-card]'),thumb=c.querySelector('[data-linuxdo-role=onebox-thumbnail]'),im=thumb?.querySelector('img');return {title:c.querySelector('[data-linuxdo-role=onebox-title]').textContent,description:c.querySelector('[data-linuxdo-role=onebox-description]')?.textContent,format:c.dataset.linuxdoOgFormat,rect:[r.left,r.right,r.width,r.height],border:getComputedStyle(a).borderBottomWidth,thumbHeight:thumb?.getBoundingClientRect().height,thumbWidth:thumb?.getBoundingClientRect().width,imageHeight:im?.getBoundingClientRect().height,natural:im?.naturalWidth,flow:getComputedStyle(c).flexDirection}}),prose:[sc.left,sc.right]}})()`)
  const results=[]
  const verify=g=>{
    assert.equal(g.cardData.length,2)
    assert.match(g.cardData[0].title,/FolioKey/)
    assert.ok(g.cardData[0].description)
    assert.equal(g.cardData[0].format,'landscape');assert.equal(g.cardData[0].flow,'column');assert.ok(g.cardData[0].thumbWidth>=g.cardData[0].rect[2]*.8,JSON.stringify(g.cardData[0]))
    assert.ok(g.cardData[0].natural>0);assert.ok(g.cardData[0].imageHeight<=g.cardData[0].thumbHeight+1)
    assert.ok(g.cardData.every(c=>c.border==='0px'&&c.rect[0]>=g.prose[0]-1&&c.rect[1]<=g.prose[1]+1))
    assert.equal(g.sourceLinks.find(l=>l.url==='https://github.com/example/FolioKey').display,'none')
    assert.equal(g.sourceLinks.find(l=>l.url==='https://github.com/example/FolioKey/releases/tag/v1.2.3').display,'none')
    assert.notEqual(g.sourceLinks.find(l=>l.url==='https://example.com/not-a-rich-preview').display,'none')
  }
  try{
    for(const scheme of ['pearl','buer','ink','celadon','dusk','amber'])for(const theme of ['light','dark']){
      await ev(`document.documentElement.dataset.scheme=${JSON.stringify(scheme)};document.documentElement.dataset.theme=${JSON.stringify(theme)};true`);await wait(130)
      const g=await check();verify(g);results.push({theme,scheme,...g})
      if(scheme==='pearl'||scheme==='buer'){
        const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-OG-'+scheme+'-'+theme+'.png'),Buffer.from(shot.data,'base64'))
      }
    }
    for(const width of [320,390,768]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:860,deviceScaleFactor:2.5,mobile:true});await wait(150)
      const g=await check();verify(g);results.push({width,...g})
    }
  }finally{
    await send('Emulation.clearDeviceMetricsOverride')
    await ev(`(()=>{const root=document.documentElement;const prev=${JSON.stringify(original)};for(const key of ['theme','scheme']){if(prev[key]===undefined)delete root.dataset[key];else root.dataset[key]=prev[key]}return true})()`)
  }
  const safety=await ev('window.nativeBlockedPreview()');assert.equal(safety,true)
  // Read public repository metadata through the actual Android plugin, not
  // the fixture provider. A blocked network is reported as fallback.
  const live=await ev('window.livePublicOG()')
  let liveCard=false,liveDimensions=null
  if(live.available){
    assert.match(live.title,/Discourse|discourse/i);assert.equal(live.host,'github.com')
    await ev('window.showLiveOGFixture();true')
    await until("document.querySelector('#newsnook-og-fixture .linuxdo-og-card')?.textContent.includes('discourse/discourse')")
    if(live.image){
      await until("document.querySelector('#newsnook-og-fixture .linuxdo-og-card img')?.naturalWidth>0")
      await until("(()=>{const c=document.querySelector('#newsnook-og-fixture .linuxdo-og-card'),img=c?.querySelector('img');return img&&((img.naturalWidth>=320&&img.naturalWidth/img.naturalHeight>=1.5)?c.dataset.linuxdoOgFormat==='landscape':true)})()")
      liveDimensions=await ev("(()=>{const c=document.querySelector('#newsnook-og-fixture .linuxdo-og-card'),i=c.querySelector('img');return {width:i.naturalWidth,height:i.naturalHeight,format:c.dataset.linuxdoOgFormat,objectFit:getComputedStyle(i).objectFit}})()")
      if(liveDimensions.width>=320&&liveDimensions.width/liveDimensions.height>=1.5){
        assert.equal(liveDimensions.format,'landscape');assert.equal(liveDimensions.objectFit,'contain')
      }
    }
    await wait(150)
    const ss=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-真实GitHub预览.png'),Buffer.from(ss.data,'base64'))
    liveCard=true
  }
  writeFileSync(join(dir,'results.json'),JSON.stringify({results,safety,live,liveCard,liveDimensions},null,2))
  await ev('window.disposeOGFixture?.();true')
  console.log(JSON.stringify({owner:0,themeChecks:12,viewportChecks:3,safety,live,liveCard,liveDimensions,output:dir}))
}finally{ws?.close();adb('forward','--remove','tcp:'+port)}
