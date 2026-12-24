// Run against an already installed debug APK and an explicitly selected emulator.
// The fixture replaces forum reads with 57 synthetic floors; Share and Filesystem stay native.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
const [, ,serial,outArg]=process.argv
if (!serial || !outArg) throw Error('Usage: node scripts/verify-linuxdo-export-mumu.mjs SERIAL OUTPUT_DIRECTORY')
const dir=resolve(outArg);mkdirSync(dir,{recursive:true})
const adb=(...args)=>execFileSync('adb',['-s',serial,...args],{encoding:'utf8',timeout:20000}).trim()
assert.equal(adb('shell','am','get-current-user'),'0','Use current owner; never switch user profiles')
const pkg='com.aizeek.newsnook.debug'
const pid=adb('shell','pidof',pkg)
const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
const wait=(ms)=>new Promise(r=>setTimeout(r,ms))
let ws
try{
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  const page=pages.find(t=>t.type==='page' && /^https?:\/\/localhost\//.test(t.url))
  assert.ok(page,'Expected the debug APK main WebView, not an external page')
  ws=new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej})
  let seq=0;const pending=new Map()
  ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.id)pending.get(v.id)?.(v)}
  const send=(method,params={})=>new Promise((res,rej)=>{const id=++seq; const timeout=setTimeout(()=>{pending.delete(id);rej(Error(method+' timeout'))},12000);pending.set(id,v=>{clearTimeout(timeout);pending.delete(id);v.error?rej(Error(v.error.message)):res(v.result)});ws.send(JSON.stringify({id,method,params}))})
  const ev=async expression=>{const v=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.exception?.description||v.exceptionDetails.text);return v.result.value}
  const code=(await build({entryPoints:['scripts/fixtures/linuxdo-export-mumu.tsx'],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',minify:true,target:'chrome100',define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{"PROD":true,"DEV":false,"MODE":"production"}'},loader:{'.css':'empty'}})).outputFiles[0].text
  await ev('window.disposeExportFixture?.();true')
  await ev(code+';true')
  const until=async(expr)=>{for(let i=0;i<75;i++){const v=await ev(expr);if(v)return v;await wait(120)}throw Error('Not visible: '+expr)}
  const tap=async(sel)=>{const pt=await until(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
  const launcher=await until(`(()=>{const b=document.querySelector('#newsnook-test-only button[aria-label="导出帖子为 Markdown"]');if(!b)return null;const r=b.getBoundingClientRect();return {label:b.innerText,width:r.width,height:r.height}})()`)
  assert.match(launcher.label,/导出/);assert.ok(launcher.height>=44)
  const header=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-顶部导出入口.png'),Buffer.from(header.data,'base64'))
  await tap('#newsnook-test-only button[aria-label="导出帖子为 Markdown"]')
  await until("document.querySelector('[role=dialog][aria-labelledby]')?.innerText.includes('已整理 57')")
  const doc=await ev("document.querySelector('[role=dialog][aria-labelledby]').innerText")
  // Explicitly load the lazy history stylesheet: without this step the prior regression
  // was invisible in a fresh WebView. It must not affect the detached export panel.
  const history = readdirSync('dist/assets').find(f=>f.includes('history-editorial')&&f.endsWith('.css'))
  const historyCss=history ? readFileSync(join('dist/assets',history),'utf8') : readFileSync('src/styles/history-editorial.css','utf8')
  await ev(`(()=>{const s=document.createElement('style');s.id='newsnook-export-history-check';s.textContent=${JSON.stringify(historyCss)};document.head.appendChild(s);return true})()`)
  const original=await ev("({ theme:document.documentElement.dataset.theme, scheme:document.documentElement.dataset.scheme })")
  const colors=[]
  try {
    for(const scheme of ['buer','pearl','celadon','amber','dusk','ink']) {
      for(const theme of ['light','dark']) {
        await ev(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.dataset.scheme=${JSON.stringify(scheme)};true`)
        await wait(200)
        const appearance=await ev(`(()=>{const panel=document.querySelector('[data-linuxdo-export-panel]'),s=getComputedStyle(panel),r=panel.getBoundingClientRect();const parent=document.querySelector('[data-linuxdo-export-overlay]');return {background:s.backgroundColor,foreground:s.color,alpha:s.opacity,rect:[r.left,r.top,r.right,r.bottom],clip:r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,buttons:[...panel.querySelectorAll('.linuxdo-export-actions button')].map(b=>({height:b.getBoundingClientRect().height,background:getComputedStyle(b).backgroundColor,foreground:getComputedStyle(b).color})),topmost:panel.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-6)),viewport:[innerWidth,innerHeight],hasHistory:!!document.getElementById('newsnook-export-history-check')}})()`)
        assert.match(appearance.background,/^rgb\(/,`${scheme}/${theme}: opaque background`);assert.notEqual(appearance.background,'rgba(0, 0, 0, 0)')
        assert.equal(appearance.alpha,'1');assert.ok(appearance.clip, JSON.stringify(appearance));assert.ok(appearance.topmost);assert.ok(appearance.hasHistory);assert.equal(appearance.buttons.length,2);assert.ok(appearance.buttons.every(b=>b.height>=44))
        colors.push({scheme,theme,...appearance})
        if (scheme==='pearl'||scheme==='buer') {
          const ss=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-导出-'+scheme+'-'+theme+'.png'),Buffer.from(ss.data,'base64'))
        }
      }
    }
  } finally {
    await ev(`(()=>{const root=document.documentElement;const previous=${JSON.stringify(original)};for(const k of ['theme','scheme']){if(previous[k]===undefined)delete root.dataset[k];else root.dataset[k]=previous[k]}document.getElementById('newsnook-export-history-check')?.remove();return true})()`)
  }

  // Narrow screens and long Chinese titles must leave both actions reachable.
  const geometry=[]
  const oldTitle=await ev("document.querySelector('.linuxdo-export-card h3').textContent")
  try {
    await ev("document.querySelector('.linuxdo-export-card h3').textContent='这是一条用于检查极窄手机布局的长标题，包含链接导出、楼层回复和更多的特殊长文字。'.repeat(4);true")
    for (const [width,height] of [[320,640],[390,844],[640,360]]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2.5,mobile:true})
      await wait(180)
      const g=await ev(`(()=>{const panel=document.querySelector('[data-linuxdo-export-panel]'),r=panel.getBoundingClientRect();return{panel:[r.left,r.top,r.right,r.bottom],viewport:[innerWidth,innerHeight],scroll:[panel.clientHeight,panel.scrollHeight],primary:document.querySelector('.linuxdo-export-primary').getBoundingClientRect().height}})()`)
      assert.ok(g.panel[0]>=-1&&g.panel[2]<=g.viewport[0]+1&&g.panel[3]<=g.viewport[1]+1,JSON.stringify(g));assert.ok(g.primary>=44)
      geometry.push(g)
    }
  } finally {
    await send('Emulation.clearDeviceMetricsOverride')
    await ev(`document.querySelector('.linuxdo-export-card h3').textContent=${JSON.stringify(oldTitle)};true`)
    await wait(200)
  }
  writeFileSync(join(dir,'geometry-regression.json'),JSON.stringify(geometry,null,2))
  // The production app should write to public Downloads/NewsNook using MediaStore.
  // Assert a newly created file, rather than accepting a leftover from an earlier run.
  const fileName='LinuxDO-987654321-导出验收.md'
  const directory='/sdcard/Download/NewsNook'
  const files=()=>{
    try { return adb('shell','ls',directory).split(/\r?\n/).filter(n=>n.startsWith('LinuxDO-987654321-导出验收')&&n.endsWith('.md')) }
    catch { return [] }
  }
  const before=new Set(files())
  await tap('.linuxdo-export-primary')
  await until("!document.querySelector('[data-linuxdo-export-panel]')")
  const receipt=await until("document.querySelector('[data-linuxdo-topic-feedback]')?.textContent.includes('下载/NewsNook') && document.querySelector('[data-linuxdo-topic-feedback]').textContent")
  const notice=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(dir,'MuMu-保存成功提示.png'),Buffer.from(notice.data,'base64'))
  const localFilename=files().find(n=>!before.has(n))
  assert.ok(localFilename,'Expected a newly created shared-storage Markdown in Download/NewsNook')
  const installedPath=directory+'/'+localFilename
  const savedMd=execFileSync('adb',['-s',serial,'exec-out','cat',installedPath],{encoding:'utf8'})
  assert.equal(savedMd.match(/^## \[#\d+ /gm)?.length,57);assert.match(savedMd,/fixture-boost/);assert.match(savedMd,/点赞：19 · :star: × 2/);assert.match(savedMd,/本地测试楼层 57/)
  writeFileSync(join(dir,'MuMu-本地保存验收.md'),savedMd)
  writeFileSync(join(dir,'theme-regression.json'),JSON.stringify(colors,null,2))
  await tap('#newsnook-test-only button[aria-label="导出帖子为 Markdown"]')
  await until("document.querySelector('[data-linuxdo-export-panel]')?.innerText.includes('已整理 57')")
  await tap('.linuxdo-export-actions .linuxdo-export-secondary')
  let chooser=false; for(let i=0;i<20;i++){const top=adb('shell','dumpsys','activity','activities');if(/(?:topResumedActivity=|mResumedActivity:).*(?:Chooser|Resolver)Activity/.test(top) || (/mLastPausedActivity:.*com.android.intentresolver\//.test(top) && /topResumedActivity=.*com.google.android.gms\/[^\n]*sharing/.test(top))){chooser=true;break}await wait(200)}
  assert.ok(chooser,'Expected real Android system share sheet')
  const md=execFileSync('adb',['-s',serial,'exec-out','run-as',pkg,'cat','cache/'+fileName],{encoding:'utf8'})
  assert.equal(md.match(/^## \[#\d+ /gm)?.length,57);assert.match(md,/fixture-boost/);assert.match(md,/点赞：19 · :star: × 2/);assert.match(md,/回复 \[#1\]/);assert.match(md,/本地测试楼层 57/)
  writeFileSync(join(dir,fileName),md)
  adb('shell','input','keyevent','4');await wait(350)
  await ev('window.disposeExportFixture?.();true')
  console.log(JSON.stringify({owner:0,webView:page.type,visible:doc,verifiedFloors:57,opaqueThemeChecks:colors.length,layoutChecks:geometry.length,launcher,receipt,localSave:installedPath,systemShare:true,output:dir}))
}finally{ws?.close();adb('forward','--remove','tcp:'+port)}
