// Real UI geometry and tap verification against a running MuMu debug WebView.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
const [, ,serial,outArg]=process.argv
if(!serial||!outArg)throw Error('Usage: verify-linuxdo-onebox-mumu.mjs SERIAL OUTPUT_DIR')
const dir=resolve(outArg);mkdirSync(dir,{recursive:true})
const adb=(...args)=>execFileSync('adb',['-s',serial,...args],{encoding:'utf8',timeout:20000}).trim()
assert.equal(adb('shell','am','get-current-user'),'0')
const pid=adb('shell','pidof','com.aizeek.newsnook.debug')
const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
let ws
const wait=ms=>new Promise(r=>setTimeout(r,ms))
try {
  const page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page'&&/^https?:\/\/localhost\//.test(p.url))
  assert.ok(page)
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej})
  const pending=new Map();let seq=0;ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.id)pending.get(v.id)?.(v)}
  const send=(method,params={})=>new Promise((res,rej)=>{const id=++seq,t=setTimeout(()=>{pending.delete(id);rej(Error(method+' timeout'))},15000);pending.set(id,v=>{clearTimeout(t);pending.delete(id);v.error?rej(Error(v.error.message)):res(v.result)});ws.send(JSON.stringify({id,method,params}))})
  const ev=async expression=>{const v=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.exception?.description||v.exceptionDetails.text);return v.result.value}
  const until=async expr=>{for(let i=0;i<100;i++){const v=await ev(expr);if(v)return v;await wait(100)}throw Error('Not visible: '+expr)}
  const code=(await build({entryPoints:['scripts/fixtures/linuxdo-onebox-mumu.tsx'],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',minify:true,target:'chrome100',define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{"PROD":true,"DEV":false,"MODE":"production"}'},loader:{'.css':'empty'}})).outputFiles[0].text
  await ev('window.disposeOneboxFixture?.();true');await ev(code+';true')
  await until("document.querySelectorAll('#newsnook-onebox-fixture [data-linuxdo-onebox-layout=compact]').length===2")
  const original=await ev("({theme:document.documentElement.dataset.theme,scheme:document.documentElement.dataset.scheme})")
  const results=[]
  try {
    const measure=async()=>await ev(`(()=>{const host=document.querySelector('#newsnook-onebox-fixture'),scope=host.querySelector('[data-linuxdo-post-number="1"]'),card=scope.querySelector('[data-linuxdo-onebox-layout=compact]'),title=card.querySelector('[data-linuxdo-role=onebox-title]'),desc=card.querySelector('[data-linuxdo-role=onebox-description]'),thumb=card.querySelector('[data-linuxdo-role=onebox-thumbnail]'),style=getComputedStyle(title),r=card.getBoundingClientRect(),a=title.getBoundingClientRect(),t=thumb.getBoundingClientRect(),prose=scope.querySelector('.reader-prose'),pr=prose.getBoundingClientRect(),chips=[...scope.querySelectorAll('[data-linuxdo-role=inline-onebox]')].map(e=>({text:e.textContent,rect:[e.getBoundingClientRect().left,e.getBoundingClientRect().right],height:e.getBoundingClientRect().height,whiteSpace:getComputedStyle(e).whiteSpace}));return {viewport:[innerWidth,innerHeight],card:[r.left,r.right,r.width],body:[pr.left,pr.right],title:[a.left,a.right,a.height],titleClamp:style.webkitLineClamp,descriptionClamp:getComputedStyle(desc).webkitLineClamp,thumb:[t.left,t.right,t.width,t.height],imageHeight:thumb.querySelector('img').getBoundingClientRect().height,cardLinkBorder:getComputedStyle(card.querySelector('[data-linuxdo-role=onebox-card]')).borderBottomWidth,chips,background:getComputedStyle(card).backgroundColor,titleColor:style.color,ordinary:getComputedStyle(scope.querySelector('a[href="https://example.invalid/long-description"]')).display}})()`)
    for(const scheme of ['pearl','buer','ink','celadon','dusk','amber']){
      for(const theme of ['light','dark']){
        await ev(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.dataset.scheme=${JSON.stringify(scheme)};true`);await wait(150)
        const g=await measure();assert.equal(g.titleClamp,'2');assert.equal(g.descriptionClamp,'2');assert.equal(g.cardLinkBorder,'0px');assert.ok(g.imageHeight<=g.thumb[3]+1,JSON.stringify(g));assert.ok(g.thumb[0]>=g.title[1]-1);assert.ok(g.card[0]>=g.body[0]-1&&g.card[1]<=g.body[1]+1);assert.ok(g.chips.every(c=>c.rect[0]>=g.body[0]-1&&c.rect[1]<=g.body[1]+1&&c.whiteSpace==='nowrap'));assert.equal(g.ordinary,'inline')
        results.push({scheme,theme,...g})
        if(scheme==='pearl'||scheme==='buer'){
          const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-链接预览-'+scheme+'-'+theme+'.png'),Buffer.from(shot.data,'base64'))
        }
      }
    }
    for(const width of [320,390,768]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:820,deviceScaleFactor:2.5,mobile:true});await wait(180)
      const g=await measure();assert.ok(g.card[0]>=0&&g.card[1]<=g.viewport[0]+1,JSON.stringify(g));assert.ok(g.thumb[0]>=g.title[1]-1);assert.ok(g.chips.every(c=>c.rect[0]>=g.body[0]-1&&c.rect[1]<=g.body[1]+1))
      results.push({size:width,...g})
      if(width===320){const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-链接预览-320px.png'),Buffer.from(shot.data,'base64'))}
    }
  } finally {
    await send('Emulation.clearDeviceMetricsOverride')
    await ev(`(()=>{const root=document.documentElement;const previous=${JSON.stringify(original)};for(const k of ['theme','scheme']){if(previous[k]===undefined)delete root.dataset[k];else root.dataset[k]=previous[k]}return true})()`)
  }
  const tap=async selector=>{
    await ev(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'});true`)
    await wait(300)
    const point=await ev(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});for(const r of e.getClientRects()){const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);if(hit&&e.contains(hit))return{x,y}}return null})()`)
    assert.ok(point,'Tap target must actually be visible: '+selector)
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
    await wait(70)
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await wait(180)
  }
  await tap('#newsnook-onebox-fixture [data-linuxdo-role=onebox-topic] [data-linuxdo-role=onebox-card]')
  await until('window.oneboxCalls.length>=1')
  await tap('#newsnook-onebox-fixture a[data-linuxdo-role=inline-onebox][href="https://linux.do/t/topic/987650013"]')
  await until('window.oneboxCalls.length>=2')
  await tap('#newsnook-onebox-fixture a[href="https://linux.do/u/fixture-author"]')
  await until('window.oneboxCalls.length>=3')
  const calls=await ev('window.oneboxCalls')
  assert.deepEqual(calls,[{kind:'topic',id:987650012,number:6},{kind:'topic',id:987650013},{kind:'user',name:'fixture-author'}])
  const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-站内和复杂预览.png'),Buffer.from(shot.data,'base64'))
  writeFileSync(join(dir,'results.json'),JSON.stringify({results,calls},null,2))
  await ev('window.disposeOneboxFixture?.();true')
  console.log(JSON.stringify({owner:0,themeChecks:12,viewportChecks:3,calls,output:dir}))
} finally {ws?.close();adb('forward','--remove','tcp:'+port)}
