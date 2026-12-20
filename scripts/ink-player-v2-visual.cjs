/* Manual visual verification. Uses local Chrome DevTools; no production dependency. */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const chrome = process.env.CHROME_PATH ||
  (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome')
const port = 9241
const previewPort = Number(process.env.INK_PLAYER_PREVIEW_PORT || 5179)
const evidenceDir = path.resolve('evidence/ink-player-v2')
fs.mkdirSync(evidenceDir,{recursive:true})
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-player-v2-cdp-'))
const args = ['--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run',
  '--remote-allow-origins=*', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1280,900', 'about:blank']
const child = spawn(chrome, args, { stdio:'ignore' })
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function connect(targetId) {
  let target
  for (let attempt=0; attempt<35; attempt++) {
    try {
      const response=await fetch(`http://127.0.0.1:${port}/json/list`)
      target=(await response.json()).find(item=>item.type==='page' && (!targetId || item.id===targetId))
      if(target) break
    } catch {}
    await pause(200)
  }
  if(!target) throw new Error('Chrome DevTools connection failed')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  const pending = new Map()
  let sequence=0
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
  ws.onmessage=evt=>{
    const payload=JSON.parse(evt.data)
    if(!payload.id)return
    const item=pending.get(payload.id)
    if(!item)return
    pending.delete(payload.id)
    if(payload.error)item.reject(new Error(JSON.stringify(payload.error)))
    else item.resolve(payload.result)
  }
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))
  })
  return {send,close:()=>ws.close()}
}
async function main(){
  let {send,close}=await connect()
  // Chromium can retain synthetic pinch contacts across Page.navigate. On
  // Edge the next page received neither pointerdown nor pointermove. Keep all
  // post-pinch assertions in the same scene, isolate the next fixture target.
  async function nextGestureScene() {
    await send('Page.navigate',{url:'about:blank'})
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    close()
    ;({send,close}=await connect(targetId))
    await send('Page.enable')
    await send('Runtime.enable')
  }
  await send('Page.enable')
  await send('Runtime.enable')
  async function evaluate(expression) {
    const out=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(out.exceptionDetails)throw new Error(out.exceptionDetails.text)
    return out.result?.value
  }
  async function setup(width,height,scene='inline') {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500})
    await send('Page.navigate',{url:'about:blank'})
    await pause(160)
    await send('Page.navigate',{url:`http://127.0.0.1:${previewPort}/scripts/fixtures/ink-player-v2/preview.html?scene=${scene}`})
    let ready = false
    for (let probe = 0; probe < 280; probe++) {
      ready = await evaluate(`location.search.includes('scene=${scene}') &&
        document.querySelector('[data-video-stage] video')?.readyState >= 1 &&
        ('${scene}' !== 'floating' || Boolean(document.querySelector('[data-floating-video-window] .ink-player-more-control')))`)
      if (ready) break
      await pause(250)
    }
    if(!ready)throw new Error('Player not mounted: '+scene+' '+await evaluate("JSON.stringify({url:location.href,ready:document.readyState,html:document.body?.innerHTML.slice(0,380),overlay:document.querySelector('vite-error-overlay')?.shadowRoot?.innerText?.slice(0,300)})"))
    if (scene === 'inline') {
      for (let probe=0;probe<35;probe++) {
        if (await evaluate("Boolean(document.querySelector('button[aria-label=\"全屏\"]'))")) break
        await pause(150)
      }
    }
  }
  async function screenshot(name) {
    const out=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true})
    fs.writeFileSync(path.join(evidenceDir,name+'.png'),Buffer.from(out.data,'base64'))
    const metrics=await evaluate(`JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,stage:(()=>{const e=document.querySelector('[data-video-stage]');const r=e?.getBoundingClientRect();return r?{left:r.left,right:r.right,top:r.top,bottom:r.bottom}:null})()})`)
    console.log(name,metrics)
  }
  async function click(selector) {
    const xy=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;e.scrollIntoView({block:'end'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
    if(!xy)throw new Error('Missing '+selector)
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:xy.x,y:xy.y,button:'left',clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:xy.x,y:xy.y,button:'left',clickCount:1})
    await pause(550)
  }
  try{
    // DOM presence is insufficient: overflow:hidden used to crop the first rates
    // and the whole mini-player action row out of the actual hit test surface.
    const touchControl = async selector => {
      const point=await evaluate('('+((selector)=>{
        const el=document.querySelector(selector)
        if (!el) return null
        const scrollArea=el.closest('.ink-player-option-items, .ink-player-panel-items')
        if (scrollArea) el.scrollIntoView({block:'nearest'})
        const r=el.getBoundingClientRect(),stage=el.closest('[data-video-stage]').getBoundingClientRect()
        const x=r.x+r.width/2,y=r.y+r.height/2
        if (r.width<24 || r.height<24 || r.left<stage.left-1 || r.top<stage.top-1 ||
            r.right>stage.right+1 || r.bottom>stage.bottom+1 || !el.contains(document.elementFromPoint(x,y))) return null
        return {x,y}
      }).toString()+')('+JSON.stringify(selector)+')')
      if(!point)throw new Error('Unreachable control: '+selector)
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]})
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await pause(320)
    }
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
    for(const width of [320,393]) {
      await setup(width,780)
      await touchControl('button[aria-label="播放速度"]')
      await screenshot('rate-'+width)
      await touchControl('.ink-player-rate-menu button:first-child')
      if(await evaluate("document.querySelector('video').playbackRate")!==.75)throw new Error('First rate was not applied')
      await touchControl('button[aria-label="播放速度"]')
      await touchControl('.ink-player-rate-menu button:last-child')
      if(await evaluate("document.querySelector('video').playbackRate")!==2)throw new Error('Last rate was not applied')
    }
    await setup(320,780,'floating')
    await pause(500)
    await evaluate("window.inkOriginal=document.querySelector('video');window.inkOriginal.currentTime=8;true")
    await touchControl('[data-video-compact] [aria-label="静音"]')
    if(!await evaluate("window.inkOriginal.muted"))throw new Error('Floating mute was not applied')
    await touchControl('[data-video-compact] [aria-label="更多操作"]')
    await screenshot('floating-more-320')
    await touchControl('.ink-player-option-items [aria-label="前进 15 秒"]')
    if(!await evaluate("window.inkOriginal.currentTime>22"))throw new Error('Floating seek was not applied')
    await touchControl('[data-video-compact] [aria-label="全屏"]')
    await touchControl('[data-video-fullscreen] [aria-label="退出全屏"]')
    if(!await evaluate("document.querySelector('[data-video-compact] video')===window.inkOriginal && window.inkOriginal.muted && window.inkOriginal.currentTime>22"))throw new Error('Fullscreen lost floating media state')
    await send('Emulation.setTouchEmulationEnabled',{enabled:false})
    await setup(393,852)
    await screenshot('mobile-inline-cdp')
    await click('button[aria-label="全屏"]')
    console.log('mobile fullscreen',await evaluate("JSON.stringify({fullscreen:Boolean(document.fullscreenElement),data:document.querySelector('[data-video-fullscreen]')?.dataset.videoFullscreen})"))
    await screenshot('mobile-fullscreen-cdp')
    await setup(844,390)
    await click('button[aria-label="全屏"]')
    await screenshot('landscape-fullscreen-cdp')
    // Browser compositor proof: real touch events, including first-stroke downward
    // drags and a two-finger pinch with separate finger release events.
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
    const gestureBox = JSON.parse(await evaluate(`JSON.stringify((()=>{const r=document.querySelector('[data-video-gesture-surface]')?.getBoundingClientRect();return r?{left:r.left,top:r.top,width:r.width,height:r.height}:null})())`))
    if (!gestureBox || gestureBox.width < 100) throw new Error('Missing fullscreen gesture surface')
    const pt=(id,x,y)=>({id,x:Math.round(gestureBox.left+gestureBox.width*x),y:Math.round(gestureBox.top+gestureBox.height*y)})
    const touch=async(type,points)=>{
      await send('Input.dispatchTouchEvent',{type,touchPoints:points})
      await pause(90)
    }
    const getHud=async()=>await evaluate("document.querySelector('[data-ink-hud]')?.getAttribute('data-ink-hud') || ''")
    await touch('touchStart',[pt(1,.15,.22)])
    await touch('touchMove',[pt(1,.15,.40)])
    if (await getHud() !== 'brightness') throw new Error('First downward left stroke must immediately adjust brightness')
    await screenshot('touch-brightness-down-cdp')
    await touch('touchEnd',[])
    await pause(640)
    if(await getHud())throw new Error('Brightness HUD did not dismiss')

    await touch('touchStart',[pt(2,.82,.22)])
    await touch('touchMove',[pt(2,.82,.42)])
    if(await getHud()!=='volume')throw new Error('First downward right stroke must immediately adjust volume')
    await touch('touchEnd',[])
    await pause(640)
    if(await getHud())throw new Error('Volume HUD did not dismiss')
    // Restore the fallback brightness before recording the separate zoom case.
    await touch('touchStart',[pt(5,.18,.49)])
    await touch('touchMove',[pt(5,.18,.14)])
    await touch('touchEnd',[])
    await pause(650)

    await touch('touchStart',[pt(3,.41,.52)])
    await touch('touchStart',[pt(3,.41,.52),pt(4,.59,.52)])
    await touch('touchMove',[pt(3,.36,.52),pt(4,.68,.52)])
    if(await getHud()!=='center')throw new Error('Pinch did not show a zoom HUD')
    await screenshot('touch-zoom-hud-cdp')
    await touch('touchEnd',[pt(4,.68,.52)])
    await touch('touchEnd',[])
    await pause(700)
    if(await getHud())throw new Error('Zoom HUD did not dismiss after all fingers lifted')
    await screenshot('touch-zoom-dismissed-cdp')
    await send('Emulation.setTouchEmulationEnabled',{enabled:false})
    if(await evaluate(`Boolean(document.querySelector('button[aria-label="媒体资源"]'))`)){
      await click('button[aria-label="媒体资源"]')
      await screenshot('landscape-sources-cdp')
    }
    async function verifyFloatingActions() {
      const metrics = JSON.parse(await evaluate(`JSON.stringify((()=>{
        const frame=document.querySelector('[data-floating-video-window]');
        const restore=frame?.querySelector('button[aria-label="恢复播放页"]');
        const close=frame?.querySelector('button[aria-label="关闭悬浮播放"]');
        if(!frame||!restore||!close)return null;
        const f=frame.getBoundingClientRect(),r=restore.getBoundingClientRect(),c=close.getBoundingClientRect();
        const hit=rect=>document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.closest('button')?.getAttribute('aria-label');
        return {frameWidth:f.width,frameRight:f.right,restoreLeft:r.left,restoreRight:r.right,
          closeLeft:c.left,closeRight:c.right,hitRestore:hit(r),hitClose:hit(c)};
      })())`))
      console.log('floating corner controls',JSON.stringify(metrics))
      if (!metrics || metrics.restoreLeft < metrics.frameRight - 91
        || metrics.closeLeft < metrics.restoreRight - 2
        || metrics.closeRight > metrics.frameRight - 1
        || metrics.hitRestore !== '恢复播放页' || metrics.hitClose !== '关闭悬浮播放') {
        throw new Error('Floating restore/close controls are not both accessible at the right edge')
      }
    }
    await nextGestureScene()
    await setup(1180,850,'floating')
    await verifyFloatingActions()
    await screenshot('floating-cdp')
    await setup(393,852,'floating')
    await verifyFloatingActions()
    await pause(2850)
    const floatMetrics = JSON.parse(await evaluate(`JSON.stringify((()=>{const f=document.querySelector('[data-floating-video-window]');const s=f?.querySelector('[data-video-stage]');const r=f?.getBoundingClientRect();const sr=s?.getBoundingClientRect();return {width:r?.width,height:r?.height,stageHeight:sr?.height,titlebar:Boolean(f?.querySelector('.floating-video-titlebar')),actions:f?.querySelectorAll('.floating-video-actions button').length,resize:Boolean(f?.querySelector('[aria-label="调整悬浮窗口大小"]')),seekRight:f?.querySelector('.ink-seek')?.getBoundingClientRect().right,resizeLeft:f?.querySelector('.floating-video-resize')?.getBoundingClientRect().left}})())`))
    console.log('mobile floating geometry',JSON.stringify(floatMetrics))
    if (!floatMetrics.width || Math.abs(floatMetrics.height-floatMetrics.width*9/16)>2 || Math.abs(floatMetrics.height-floatMetrics.stageHeight)>2 || floatMetrics.titlebar || floatMetrics.actions!==2 || !floatMetrics.resize || floatMetrics.seekRight > floatMetrics.resizeLeft+1) throw new Error('Floating player geometry, controls or seek/resize zones overlap')
    await screenshot('mobile-floating-cdp')
    const didPlay = await evaluate(`(async()=>{const video=document.querySelector('[data-floating-video-window] video');if(!video)return false;video.muted=true;try{await video.play();return !video.paused}catch{return false}})()`)
    if (didPlay) {
      await pause(2950)
      const isHidden=await evaluate(`document.querySelector('[data-floating-video-window]')?.dataset.floatingChrome==='hidden'`)
      if(!isHidden)throw new Error('Floating controls should fade away during uninterrupted playback')
      await screenshot('mobile-floating-playing-cdp')
    }
    // Mini-player compositor proof. Real touch coordinates travel through the
    // parent window's capture handlers and the child player's pointer handlers.
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
    const miniRect = JSON.parse(await evaluate(`JSON.stringify((()=>{const r=document.querySelector('[data-floating-video-window]')?.getBoundingClientRect();return r?{left:r.left,top:r.top,width:r.width,height:r.height}:null})())`))
    if (!miniRect) throw new Error('Floating window missing for gesture verification')
    const miniPt = (id,x,y) => ({id,x:Math.round(miniRect.left+miniRect.width*x),y:Math.round(miniRect.top+miniRect.height*y)})
    const miniTouch = async (type,points) => { await send('Input.dispatchTouchEvent',{type,touchPoints:points}); await pause(105) }
    const miniHud = () => evaluate(`JSON.stringify((()=>{const e=document.querySelector('[data-floating-video-window] [data-ink-hud]');return e?{type:e.dataset.inkHud,visible:getComputedStyle(e).display!=='none',height:e.getBoundingClientRect().height}:null})())`)
    await miniTouch('touchStart',[miniPt(1,.23,.45)])
    await miniTouch('touchMove',[miniPt(1,.23,.70)])
    const brightness = JSON.parse(await miniHud())
    if(brightness?.type !== 'brightness' || !brightness.visible || brightness.height < 15)throw new Error('Mini-player brightness gesture/HUD unavailable '+JSON.stringify(brightness))
    await screenshot('mobile-floating-brightness-cdp')
    await miniTouch('touchEnd',[])
    await pause(650)
    if(JSON.parse(await miniHud()))throw new Error('Mini-player brightness HUD stuck')
    await miniTouch('touchStart',[miniPt(2,.71,.45)])
    await miniTouch('touchMove',[miniPt(2,.71,.70)])
    const volume = JSON.parse(await miniHud())
    if(volume?.type !== 'volume' || !volume.visible)throw new Error('Mini-player volume gesture/HUD unavailable')
    await screenshot('mobile-floating-volume-cdp')
    await miniTouch('touchEnd',[])
    await pause(650)
    const beforePinch=Number(await evaluate(`document.querySelector('[data-floating-video-window]').getBoundingClientRect().width`))
    await miniTouch('touchStart',[miniPt(3,.28,.45)])
    await miniTouch('touchStart',[miniPt(3,.28,.45),miniPt(4,.66,.45)])
    await miniTouch('touchMove',[miniPt(3,.23,.45),miniPt(4,.83,.45)])
    await pause(130)
    const afterPinch=Number(await evaluate(`document.querySelector('[data-floating-video-window]').getBoundingClientRect().width`))
    if(afterPinch <= beforePinch+8)throw new Error('Two-finger mini-player WINDOW resize failed')
    await screenshot('mobile-floating-pinched-cdp')
    await miniTouch('touchEnd',[miniPt(4,.83,.45)])
    await miniTouch('touchEnd',[])
    await pause(650)
    if(JSON.parse(await miniHud()))throw new Error('Window pinch must not leave video-zoom HUD')
    const enlarged = JSON.parse(await evaluate(`JSON.stringify((()=>{const r=document.querySelector('[data-floating-video-window]').getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height}})())`))
    const enlargedPt = (id,x,y) => ({id,x:Math.round(enlarged.left+enlarged.width*x),y:Math.round(enlarged.top+enlarged.height*y)})
    await miniTouch('touchStart',[enlargedPt(8,.32,.55)])
    await miniTouch('touchMove',[enlargedPt(8,.68,.56)])
    const seekHud = JSON.parse(await miniHud())
    if(seekHud?.type !== 'top' || !seekHud.visible)throw new Error('Mini-player swipe seeking did not resume after frame pinch')
    await screenshot('mobile-floating-seek-after-pinch-cdp')
    await miniTouch('touchEnd',[])
    await pause(650)
    if(JSON.parse(await miniHud()))throw new Error('Mini-player swipe HUD stuck after frame pinch')
    const playbackAvailable = await evaluate(`(async()=>{const v=document.querySelector('[data-floating-video-window] video');v.muted=true;v.currentTime=0;try{await v.play();return !v.paused}catch{return false}})()`)
    if(playbackAvailable) {
      await miniTouch('touchStart',[enlargedPt(9,.40,.55)])
      await pause(470)
      const boostState = JSON.parse(await evaluate(`JSON.stringify((()=>{
        const f=document.querySelector('[data-floating-video-window]');
        return {rate:f.querySelector('video').playbackRate,notice:f.textContent.includes('2.5x 快进中'),
          centerButton:!!f.querySelector('.ink-video-mini-toggle')};
      })())`))
      if(boostState.rate!==2.5 || !boostState.notice || boostState.centerButton)throw new Error('Mini-player boost should show only its light HUD while holding')
      await miniTouch('touchEnd',[])
      await pause(90)
      const restored = JSON.parse(await evaluate(`JSON.stringify((()=>{
        const f=document.querySelector('[data-floating-video-window]');
        return {rate:f.querySelector('video').playbackRate,notice:f.textContent.includes('2.5x 快进中')};
      })())`))
      if(restored.rate!==1 || restored.notice)throw new Error('Mini-player long press must restore speed and hide HUD immediately on touchEnd')
      // Android can cancel a pointer instead of dispatching its normal release.
      await miniTouch('touchStart',[enlargedPt(10,.42,.55)])
      await pause(470)
      if(await evaluate(`document.querySelector('[data-floating-video-window] video').playbackRate`)!==2.5)throw new Error('Second boost failed to start')
      await miniTouch('touchCancel',[])
      await pause(90)
      const cancelled = JSON.parse(await evaluate(`JSON.stringify((()=>{
        const f=document.querySelector('[data-floating-video-window]');
        return {rate:f.querySelector('video').playbackRate,notice:f.textContent.includes('2.5x 快进中')};
      })())`))
      if(cancelled.rate!==1 || cancelled.notice)throw new Error('Mini-player touchCancel left 2.5x speed/HUD latched')
    }
    await send('Emulation.setTouchEmulationEnabled',{enabled:false})
    await setup(1180,850,'page')
    await screenshot('standalone-cdp')
    const pageResources = await evaluate("JSON.stringify({button:Boolean(document.querySelector('button[aria-label=\"媒体资源\"]')),fab:Boolean(document.querySelector('.ink-player-resource-fab')),duplicatedTitle:!!document.querySelector('[data-video-page=\"true\"] .ink-video-title') && getComputedStyle(document.querySelector('[data-video-page=\"true\"] .ink-video-title')).display !== 'none'})")
    console.log('standalone controls',pageResources)
    const detail = JSON.parse(pageResources)
    if (!detail.button || detail.fab || detail.duplicatedTitle) throw new Error('Standalone layout regression')
    await click('button[aria-label="媒体资源"]')
    const sourcePanel = await evaluate("Boolean(document.querySelector('[data-ink-player-source-sheet]'))")
    if (!sourcePanel) throw new Error('Standalone source panel not available')
    await screenshot('standalone-sources-cdp')
    // Exercise the original opener, not a detached More item, on return.
    const key = async (key, windowsVirtualKeyCode) => {
      for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode})
      await pause(65)
    }
    await nextGestureScene()
    await setup(320,740,'floating')
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
    await evaluate("document.querySelector('.ink-player-more-control').focus()")
    await key(' ',32)
    await key('Tab',9)
    await key('Tab',9)
    if (!await evaluate("document.activeElement.getAttribute('aria-label')==='播放速度'")) throw new Error('More dialog Tab order')
    await key(' ',32)
    if (!await evaluate("document.activeElement.matches('.ink-player-options[aria-label=\"播放速度\"]')")) throw new Error('Speed panel lost focus')
    await key('Escape',27)
    if (!await evaluate("document.activeElement.matches('.ink-player-more-control')")) throw new Error('More opener lost focus')
    await evaluate("document.querySelector('video').muted=true;document.querySelector('video').play()")
    await pause(2900)
    if (!await evaluate("document.querySelector('[data-floating-chrome=shown]')!==null")) throw new Error('Focused controls hidden while playing')
    await evaluate("document.querySelector('video').pause();document.querySelector('.floating-video-resize').focus()")
    for(let i=0;i<6;i++) await key('ArrowLeft',37)
    await pause(200)
    const drag = async (selector, steps, cancel=false) => {
      const {x,y,width,height}=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
      for (const [i,[dx,dy]] of steps.entries()) {
        await send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{id:1,x:x+width*dx,y:y+height*dy}]})
        await pause(65)
      }
      await send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]})
      await pause(300)
    }
    await drag('.ink-seek',[[.1,.5],[.6,.5]])
    const time=await evaluate("document.querySelector('video').currentTime")
    if (time<30) throw new Error('Timeline drag failed')
    await drag('.ink-seek',[[.2,.5],[.3,.5]],true)
    if (await evaluate("document.querySelector('video').currentTime")!==time) throw new Error('Cancelled drag committed a seek')
    await evaluate("document.querySelector('.ink-seek').focus()")
    await key('Home',36)
    await key('ArrowRight',39)
    if (!await evaluate("document.querySelector('video').currentTime===.05")) throw new Error('Keyboard seeking failed')
    await touchControl('.ink-player-more-control')
    await drag('.ink-player-option-items',[.9,.7,.5,.3,.1].map(y=>[.32,y]))
    if (!await evaluate("document.querySelector('.ink-player-option-items').scrollTop>0")) throw new Error('Small window options cannot scroll')
    await screenshot('floating-more-scrolled')
    await touchControl('.ink-player-more button:last-child')
    if (!await evaluate("Boolean(document.querySelector('[data-ink-player-source-sheet]'))")) throw new Error('Floating media sources inaccessible')
    await touchControl('.ink-player-sheet-close')
    if (await evaluate("Boolean(document.querySelector('[data-ink-player-source-sheet]'))")) throw new Error('Floating media sources did not close')

  }finally{close()}
}
main().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>{
  child.kill()
  try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
})
