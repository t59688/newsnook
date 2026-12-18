import { hasPdfInk } from '../src/features/ebook/formats/androidPdfRaster'
import { createPdfRenderQueue, pdfTaskDeadline } from '../src/features/ebook/formats/pdfRenderQueue'
import { installPdfPromiseCompat } from '../src/features/ebook/formats/pdfPromiseCompat.mjs'
import { analyzePdfText } from '../src/features/ebook/formats/pdfReadingText'
import { activeContentsEntry, boundPdfZoom, readingGesture } from '../src/features/ebook/readerInteraction'
import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyBook, decodeBookText, inferTitle, importFileLimit, resolveArchivePointer, formatProgress, makePreference, textMatches, splitTextBook } from '../src/features/ebook/model'

test('prefers supported extensions without trusting MIME or treating unknown files as books', () => {
  assert.equal(classifyBook('上下册.EPUB'), 'epub')
  assert.equal(classifyBook('版本.markdown'), 'md')
  assert.equal(classifyBook('renamed.epub.exe'), undefined)
  assert.equal(inferTitle('  我的书.TXT '), '我的书')
  assert.ok(importFileLimit('pdf') > importFileLimit('txt'))
})

test('handles UTF-8, GB18030 and BOM UTF-16; rejects binary', () => {
  assert.equal(decodeBookText(Uint8Array.of(0xd6,0xd0,0xce,0xc4)), '中文')
  assert.equal(decodeBookText(Uint8Array.of(0xff,0xfe,0x41,0x00)), 'A')
  assert.equal(decodeBookText(new TextEncoder().encode('吟游·序')), '吟游·序')
  assert.throws(() => decodeBookText(Uint8Array.of(10,0,0,1,2,3)), /纯文本/)
})

test('resolves EPUB relative URI/fragment; blocks external/private/scheme/path escapes', () => {
  assert.deepEqual(resolveArchivePointer('OPS/text/01.xhtml','../img/book%20cover.jpg#id'), {path:'OPS/img/book cover.jpg',fragment:'id'})
  assert.deepEqual(resolveArchivePointer('OPS/text/01.xhtml','#章一'), {path:'OPS/text/01.xhtml',fragment:'章一'})
  for(const value of ['https://example.org/img.jpg','//example.org/img.jpg','javascript:alert(1)','../../../outside','/%2fhost/x','../../../%2e%2e/x','..\\..\\..\\test','%00x']) {
    assert.equal(resolveArchivePointer('OPS/text/01.xhtml',value), undefined, value)
  }
})

test('plain text chapter boundaries and markdown fenced blocks remain intact', () => {
  const txt = splitTextBook('序言\n这是一句话。\n\n第一章 临河\n段落。\n第二章 归来\n继续。','txt')
  assert.equal(txt[1].title,'第一章 临河')
  assert.match(txt[1].raw,/段落/)
  const md = splitTextBook('# 开始\n\n```md\n# 样例\n```\n\n## 内容\n* 世界','md')
  assert.equal(md.length,2)
  assert.match(md[0].raw,/# 样例/)
  assert.equal(md[1].title,'内容')
})

test('settings and search normalize persistently but do not accept invalid input', () => {
  assert.equal(makePreference({brightness: 0, size: 120, theme:'bad'}).size, 34)
  assert.equal(makePreference({brightness: 0, size: 120, theme:'bad'}).brightness, 32)
  for(const obsolete of ['auto','paper','sepia','night','ink']){
    assert.equal(makePreference({theme:obsolete}).surface,'app')
  }
  assert.equal(makePreference({surface:'raised'}).surface,'raised')
  assert.equal(makePreference({surface:'private-palette'}).surface,'app')
  assert.equal(formatProgress({section: 2,fraction:.5}, 10), 25)
  assert.equal(formatProgress({section: 50,fraction:30}, 10),100)
  assert.deepEqual(textMatches('The the then','the',2).map(h=>h.start),[0,4])
})

test('PDF text reflow keeps exact source text and escapes markup; graphics and multi-column pages retain original',()=>{
  const item=(str:string,x:number,y:number,hasEOL=true)=>({str,dir:'ltr',transform:[14,0,0,14,x,y],height:14,width:100,hasEOL})
  const single=analyzePdfText([item('Hello & <world>',20,500),item('follow the river',20,483)],false)
  assert.equal(single.mode,'text')
  if(single.mode==='text')assert.equal(single.html,'<p dir="auto">Hello &amp; &lt;world&gt;<span class="bk-pdf-gap" aria-hidden="true"></span>follow the river</p>')
  assert.deepEqual(analyzePdfText([],false),{mode:'original',reason:'scan'})
  assert.deepEqual(analyzePdfText([item('Text over ink',20,500)],true),{mode:'original',reason:'layout'})
  assert.deepEqual(analyzePdfText([item('Column one',20,500,false),item('Column two',300,500)],false),{mode:'original',reason:'layout'})
})
test('contents has one active anchor on a physical page, prioritizing the parent at a shared address',()=>{
  const entries=[{section:2,title:'开始',level:0},{section:2,title:'节标题',level:1},{section:4,title:'更多',level:1},{section:7,title:'下一章',level:0}]
  assert.equal(activeContentsEntry(entries,0),-1)
  assert.equal(activeContentsEntry(entries,2),0)
  assert.equal(activeContentsEntry(entries,6),2)
  assert.equal(activeContentsEntry(entries,7),3)
})
test('reader gestures separate center taps, PDF swipes, scroll and text selection',()=>{
  const from={x:160,y:280}
  const options={canSwipe:true,held:false,blocked:false,tapTurn:false}
  assert.equal(readingGesture(from,{x:163,y:282},.5,options),'controls')
  assert.equal(readingGesture(from,{x:90,y:282},.27,options),'next')
  assert.equal(readingGesture(from,{x:165,y:362},.5,options),null)
  assert.equal(readingGesture(from,from,.5,{...options,blocked:true}),null)
  assert.equal(readingGesture(from,from,.5,{...options,held:true}),null)
  assert.equal(boundPdfZoom(5),4)
  assert.equal(boundPdfZoom(.6),1)
})


test('PDF compatibility fills missing Promise.withResolvers without replacing native semantics',async()=>{
  class OldPromise<T> extends Promise<T> {}
  Object.defineProperty(OldPromise,'withResolvers',{value:undefined,configurable:true})
  installPdfPromiseCompat(OldPromise)
  const old=OldPromise as typeof OldPromise & {withResolvers:()=>{promise:Promise<string>;resolve:(s:string)=>void;reject:(reason:unknown)=>void}}
  const pending=old.withResolvers()
  assert.ok(pending.promise instanceof OldPromise)
  assert.equal(Object.getOwnPropertyDescriptor(old,'withResolvers')?.enumerable,false)
  pending.resolve('PDF ready')
  assert.equal(await pending.promise,'PDF ready')
  const rejected=old.withResolvers()
  rejected.reject(new Error('PDF failed'))
  await assert.rejects(rejected.promise,/PDF failed/)
  const original=old.withResolvers
  installPdfPromiseCompat(old)
  assert.equal(old.withResolvers,original)
})

test('PDF visual work limits parallel canvases and a queued cancellation cannot block the next page',async()=>{
  const queue=createPdfRenderQueue(1),active=new AbortController(),canceled=new AbortController(),next=new AbortController()
  let finish!:()=>void, secondStarted=false
  const first=queue(()=>new Promise<void>(resolve=>{finish=resolve}),active.signal)
  const blocked=queue(async()=>{throw new Error('canceled page must not render')},canceled.signal)
  const rejected=assert.rejects(blocked,error=>error instanceof DOMException&&error.name==='AbortError')
  const following=queue(async()=>{secondStarted=true},next.signal)
  canceled.abort()
  await rejected
  assert.equal(secondStarted,false)
  finish()
  await Promise.all([first,following])
  assert.equal(secondStarted,true)
  await assert.rejects(pdfTaskDeadline(new Promise(()=>{}),5),/载入超时/)
})

test('PDF fallback recognizes a wholly white old-WebView frame without confusing black content',()=>{
  const white=new Uint8ClampedArray(4096).fill(255)
  assert.equal(hasPdfInk(white),false)
  white[8]=40
  assert.equal(hasPdfInk(white),true)
})

test('PDF surfaces keep only recent zoom-specific frames within the reading budget',async()=>{
  const {createPdfSurfaceCache}=await import('../src/features/ebook/formats/pdfSurfaceCache')
  const cache=createPdfSurfaceCache<string>(9,3)
  cache.put('page1@1', 'first',3)
  cache.put('page2@1', 'second',3)
  cache.put('page3@1', 'third',3)
  assert.equal(cache.get('page1@1'),'first') // return navigation promotes the page
  cache.put('page1@2', 'zoomed',4)
  assert.equal(cache.get('page2@1'),undefined)
  assert.equal(cache.get('page3@1'),undefined)
  assert.equal(cache.get('page1@1'),'first')
  assert.equal(cache.get('page1@2'),'zoomed')
  cache.put('oversized', 'larger than cap',10)
  assert.equal(cache.get('oversized'),undefined)
  assert.equal(cache.get('page1@2'),'zoomed')
  cache.clear()
  assert.equal(cache.get('page1@1'),undefined)
})

test('PDF zoom projects the touched document point and clamps preview to real scroll edges',async()=>{
  const {zoomPreviewOrigin,zoomScrollTarget}=await import('../src/features/ebook/pdfZoomGeometry')
  const anchor={section:4,u:.68,v:.6,x:260,y:330}
  const rounded=({x,y}:{x:number;y:number})=>[Number(x.toFixed(1)),Number(y.toFixed(1))]
  assert.deepEqual(rounded(zoomPreviewOrigin(anchor,690,990,{left:-300,right:0,top:-400,bottom:0})),[-209.2,-264])
  assert.deepEqual(rounded(zoomPreviewOrigin(anchor,690,340,{left:-300,right:0,top:0,bottom:0})),[-209.2,0])
  const target=zoomScrollTarget(anchor,{left:8,top:24,width:690,height:990},{x:0,y:0,width:300,height:420})
  assert.deepEqual(rounded(target),[217.2,288])
})

test('extended reader preferences normalize surfaces, typography, one-hand zone, and Chinese variant safely',()=>{
  const pref=makePreference({
    surface:'sage',customSurface:'#ABC',paragraphSpacing:9,textIndent:true,textAlign:'justify',
    chineseVariant:'zh-Hant',tapZone:'onehand',volumeTurn:false,showFooter:false,customFontId:'f1',
  })
  assert.equal(pref.surface,'sage')
  assert.equal(pref.customSurface,'#aabbcc')
  assert.equal(pref.paragraphSpacing,1.8)
  assert.equal(pref.textIndent,true)
  assert.equal(pref.textAlign,'justify')
  assert.equal(pref.chineseVariant,'zh-Hant')
  assert.equal(pref.tapZone,'onehand')
  assert.equal(pref.volumeTurn,false)
  assert.equal(pref.showFooter,false)
  assert.equal(pref.customFontId,'f1')
  assert.equal(makePreference({chineseVariant:'invalid',tapZone:'bad',customSurface:'not-hex'}).chineseVariant,'none')
  assert.equal(makePreference({customSurface:'not-hex'}).customSurface,'#f4ecd8')
})

test('one-hand tap zone turns forward from both left and right edges while keeping center controls',()=>{
  const base={canSwipe:false,tapTurn:true,held:false,blocked:false,oneHand:true}
  assert.equal(readingGesture({x:20,y:200},{x:20,y:200},.1,base),'next')
  assert.equal(readingGesture({x:360,y:200},{x:360,y:200},.9,base),'next')
  assert.equal(readingGesture({x:195,y:200},{x:195,y:200},.5,base),'controls')
})

test('reading statistics summarize daily totals, consecutive streaks, and 7-day trend accurately',async()=>{
  const {summarizeReadingStats,formatReadingDuration}=await import('../src/features/ebook/readingStats')
  const now=new Date(2026,11,18,12,0,0)
  const summary=summarizeReadingStats({
    days:{'2026-12-18':900,'2026-12-17':1800,'2026-12-16':600,'2026-12-14':300},
    books:{a:3600},
  },now)
  assert.equal(summary.todaySeconds,900)
  assert.equal(summary.totalSeconds,3600)
  assert.equal(summary.streakDays,3)
  assert.equal(summary.week.length,7)
  assert.equal(summary.week[6]?.isToday,true)
  assert.equal(formatReadingDuration(900),'15 分钟')
  assert.equal(formatReadingDuration(4500),'1 小时 15 分')
})

test('ebook read-aloud identifiers match active background playback across reopen',async()=>{
  const {ebookReadAloudId,isEbookReadAloudActive}=await import('../src/features/ebook/BookTtsBar')
  const {shouldShowGlobalReadAloudBar}=await import('../src/features/readAloud/visibility')
  const id=ebookReadAloudId('book-42',3)
  assert.equal(id,'ebook:book-42:3')
  const playing={state:'playing' as const,articleId:id,segmentIndex:2,segmentCount:12,characterOffset:0}
  assert.equal(isEbookReadAloudActive(playing,'book-42'),true)
  assert.equal(isEbookReadAloudActive(playing,'book-99'),false)
  assert.equal(shouldShowGlobalReadAloudBar(playing,null),true)
  assert.equal(isEbookReadAloudActive({...playing,state:'idle'},'book-42'),false)
})
