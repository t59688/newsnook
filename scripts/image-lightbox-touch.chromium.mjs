import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// Trusted Chromium touch input, real production lightbox and a nested reader scroll host.
// Fixture CSS supplies geometry only; no simulated pointer capture or scrollTop writes.
const {outputFiles}=await build({stdin:{contents:`
import React,{useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {usePullToRefresh} from './src/hooks/usePullToRefresh'
import {useReaderFontPinch} from './src/hooks/useReaderFontPinch'
import {ImageLightbox} from './src/components/ImageLightbox'
const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="800"><rect width="500" height="800" fill="navy"/></svg>')
function App(){const [open,set]=useState(false);const ref=useRef(null);useReaderFontPinch({targetRef:ref,fontScale:1,enabled:!open,onCommit:v=>window.fontCommit=v});return <><aside id="outside"/><main ref={ref} id="reader"><button onClick={()=>set(true)}>Open image</button><section/><div id="rail"><div/></div></main>{open&&<ImageLightbox src={src} alt="portrait" index={0} total={1} onClose={()=>set(false)}/>}</>}
function FeedInput(){const surfaceRef=useRef(null); const {containerRef,indicatorRef,phase}=usePullToRefresh({surfaceRef,reduced:true,onRefresh:()=>window.unexpectedRefresh=true}); return <><i ref={indicatorRef}/><main id="feed" data-phase={phase} ref={containerRef} style={{height:'100dvh',overflowY:'auto'}}><section ref={surfaceRef}>Feed</section></main></>}
const root=createRoot(document.querySelector('#root')); root.render(<App/>); window.showFeed=()=>root.render(<FeedInput/>)

`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'}})
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_AGENT_CHROMIUM||undefined})
try {
 const page=await browser.newPage({viewport:{width:400,height:700},isMobile:true,hasTouch:true})
 await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}#reader{height:100dvh;overflow:auto;touch-action:pan-y}section{height:2200px}#rail{position:fixed;bottom:0;width:100%;height:48px;overflow-x:auto;touch-action:pan-x}#rail>div{width:1600px;height:20px}#outside{position:fixed;inset:180px auto auto 0;height:100px;width:40px;z-index:1;touch-action:none}[role=dialog]{position:fixed;inset:0;background:white}[data-image-stage]{height:500px;width:400px;touch-action:none;overflow:hidden}[data-image-stage] img{pointer-events:none}</style><div id="root"></div>')
 await page.addScriptTag({content:outputFiles[0].text})
 const c=await page.context().newCDPSession(page)
 const point=(id,x,y)=>({id,x,y})
 const touch=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints})
 await page.getByText('Open image').tap()
 const box=await page.locator('[data-image-stage]').boundingBox()
 const y=Math.round(box.y+box.height/2)
 const img=page.locator('[data-image-stage] img').first()
 const transform=()=>img.evaluate(e=>e.style.transform)
 await touch('touchStart',point(1,125,y))
 await touch('touchStart',point(1,125,y),point(2,225,y))
 await touch('touchMove',point(1,125,y),point(2,325,y))
 assert.match(await transform(),/scale\(2, 2\)/)
 // CDP touchEnd sends a release for each supplied contact; an empty list ends all.
 await touch('touchEnd',point(2,325,y))
 const before=await transform()
 await touch('touchMove',point(1,125,y-50))
 await touch('touchMove',point(1,125,y-75))
 await page.waitForFunction(t=>document.querySelector('[data-image-stage] img').style.transform!==t,before,{timeout:3000})
 await touch('touchCancel')
 await page.getByRole('button',{name:'关闭',exact:true}).tap()
 await page.waitForFunction(()=>!document.querySelector('[role=dialog]')&&document.body.style.overflow!=='hidden')
 await touch('touchStart',point(3,180,550))
 for(const v of [500,450,400,350,300]) await touch('touchMove',point(3,180,v))
 await touch('touchEnd')
 await page.waitForFunction(()=>document.querySelector('#reader').scrollTop>80)
 // One contact still belongs to a sibling overlay, a subsequent contact starts in the reader.
 // TouchEvent.touches is document-wide: a reader recognizer must not steal this new sequence.
 await page.evaluate(()=>{window.starts=[];window.addEventListener('touchstart',e=>window.starts.push([e.target.closest('#reader')!==null,e.touches.length,e.defaultPrevented]),{passive:true})})
 await touch('touchStart',point(4,15,240))
 await touch('touchStart',point(4,15,240),point(5,160,240))
 const mixed=await page.evaluate(()=>window.starts.at(-1))
 assert.deepEqual(mixed,[true,2,false],'reader must not prevent a start whose other contact belongs outside it')
 await touch('touchCancel')
 // An independent native horizontal surface still scrolls and two reader-owned fingers still pinch.
 await touch('touchStart',point(6,330,675))
 for(const x of [280,230,180,130,80]) await touch('touchMove',point(6,x,675))
 await touch('touchEnd')
 await page.waitForFunction(()=>document.querySelector('#rail').scrollLeft>50)
 await touch('touchStart',point(7,105,350))
 await touch('touchStart',point(7,105,350),point(8,205,350))
 await touch('touchMove',point(7,105,350),point(8,235,350))
 await touch('touchMove',point(7,105,350),point(8,255,350))
 await touch('touchEnd')
 await page.waitForFunction(()=>window.fontCommit>1)
 console.log('reader horizontal scroll / pinch:',await page.evaluate(()=>[document.querySelector('#rail').scrollLeft,window.fontCommit]))
 console.log('OK pinch to remaining vertical finger, cancel, dismiss, native reader scroll:',await page.locator('#reader').evaluate(e=>e.scrollTop))
 // Lose a real terminal event before it reaches the feed without altering its
 // touchmove handler or scroll position. The next contact must scroll naturally.
 await page.evaluate(()=>window.showFeed())
 await page.locator('#feed').waitFor()
 await page.evaluate(()=>window.addEventListener('touchend',e=>e.stopImmediatePropagation(),{capture:true,once:true}))
 await touch('touchStart',point(9,140,180))
 for (const v of [210,250,280]) await touch('touchMove',point(9,140,v))
 await page.waitForFunction(()=>['pulling','ready'].includes(document.querySelector('#feed').dataset.phase))
 await touch('touchEnd')
 await touch('touchStart',point(10,170,500))
 for (const v of [465,420,375,320]) await touch('touchMove',point(10,170,v))
 await touch('touchEnd')
 await page.waitForFunction(()=>document.querySelector('#feed').scrollTop>80,null,{timeout:3000})
 assert.equal(await page.evaluate(()=>Boolean(window.unexpectedRefresh)),false)
 console.log('feed native vertical after swallowed release:',await page.locator('#feed').evaluate(e=>e.scrollTop))
} finally {await browser.close()}
