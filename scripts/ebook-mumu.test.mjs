import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pdfFixtureInk } from './fixtures/ebook-mumu-png.mjs'
import { mumuPdf } from './fixtures/ebook-mumu-pdf.mjs'
import { mumuEpub } from './fixtures/ebook-mumu-epub.mjs'
import { withMuMuTranslationFixture } from './fixtures/ebook-mumu-translation.mjs'
import { withMuMuFolio } from './fixtures/ebook-mumu-folio.mjs'

const packageName='com.aizeek.newsnook.debug'
const apk=process.argv[2]
assert.ok(apk&&existsSync(apk),'Usage: npm run test:ebook-mumu -- <CloudDebug.apk>')
const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT
const adb=process.env.EBOOK_MUMU_ADB||(sdk?join(sdk,'platform-tools','adb.exe'):'adb')
const aapt=process.env.EBOOK_MUMU_AAPT
assert.ok(aapt&&existsSync(aapt),'Set EBOOK_MUMU_AAPT to Android SDK build-tools aapt.exe to verify this is the debug package.')
const manager=process.env.EBOOK_MUMU_MANAGER
assert.ok(manager&&existsSync(manager),'Set EBOOK_MUMU_MANAGER to the installed MuMuManager.exe.')
const index=process.env.EBOOK_MUMU_INDEX||'0'
const command=(file,args,encoding='utf8')=>execFileSync(file,args,{encoding,timeout:60_000,maxBuffer:32*1024*1024,windowsHide:true,stdio:['ignore','pipe','pipe']})
const appId=/^package: name='([^']+)'/m.exec(command(aapt,['dump','badging',apk]))?.[1]
assert.equal(appId,packageName,'Refusing to install any package other than the isolated NewsNook debug app.')
const deviceInfo=JSON.parse(command(manager,['info','-v','all']).trim())[index]
assert.ok(deviceInfo?.is_android_started,'Start the selected MuMu instance before running this mandatory device check.')
assert.ok(['127.0.0.1','localhost'].includes(deviceInfo.adb_host_ip)&&Number.isInteger(deviceInfo.adb_port),'No local MuMu ADB endpoint.')
const serial='127.0.0.1:'+deviceInfo.adb_port
command(adb,['connect',serial])
const device=(...args)=>command(adb,['-s',serial,...args])
assert.equal(device('get-state').trim(),'device')
const provider=device('shell','dumpsys','webviewupdate').match(/Current WebView package \(name, version\): \(([^)]+)\)/)?.[1]??'unavailable'
const android=device('shell','getprop','ro.build.version.release').trim()
const artifact=process.env.EBOOK_MUMU_ARTIFACTS||mkdtempSync(join(tmpdir(),'newsnook-mumu-'))
mkdirSync(artifact,{recursive:true})
const runId=process.env.EBOOK_MUMU_FIXTURE_ID||String(Date.now())
assert.match(runId,/^\d{8,20}$/)
const translationOnly=process.env.EBOOK_MUMU_TRANSLATION_ONLY==='1'
const folioOnly=process.env.EBOOK_MUMU_FOLIO_ONLY==='1'
const storageOnly=process.env.EBOOK_MUMU_STORAGE_ONLY==='1'
if(translationOnly||folioOnly||storageOnly)assert.ok(process.env.EBOOK_MUMU_FIXTURE_ID,'Set the previously verified synthetic fixture ID.')
const title='NewsNook-QA-'+runId
const file=title+'.pdf', local=join(artifact,file), remote='/sdcard/Download/'+file
const epubTitle=title+'-EPUB', epubFile=epubTitle+'.epub', epubLocal=join(artifact,epubFile), epubRemote='/sdcard/Download/'+epubFile
const trace={serial,android,provider,fixture:file,apk:basename(apk),checks:[]}
const scanFixture='NewsNook-Scan-'+Date.now()
const scanDirectory='/sdcard/Android/media/'+scanFixture
const scanFile=scanFixture+'.md', scanRemote=scanDirectory+'/'+scanFile, scanLocal=join(artifact,scanFile)
const scanAdded=scanFixture+'-second.md', scanAddedRemote=scanDirectory+'/'+scanAdded, scanAddedLocal=join(artifact,scanAdded)
const scanStress=scanDirectory+'/metadata-check'
const ack=label=>{trace.checks.push(label);console.log(label+': PASS')}
const appVersion=command(aapt,['dump','badging',apk]).match(/versionName='([^']+)'/)?.[1]
const localSha=createHash('sha256').update(readFileSync(apk)).digest('hex')
let inQaBook=false
const xmlPath='/data/local/tmp/newsnook-ebook-qa-'+runId+'.xml'
function unescapeAttribute(s){return s.replace(/&(?:amp|lt|gt|quot|apos|#x[a-f0-9]+|#\d+);/gi,e=>{
  const map={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}
  if(map[e])return map[e]
  if(e.startsWith('&#'))return String.fromCodePoint(e[2]==='x'?parseInt(e.slice(3,-1),16):parseInt(e.slice(2,-1),10))
  return e
})}
function nodes(){
  try{device('shell','uiautomator','dump',xmlPath)}catch(error){
    // The emulator can exit 139 after successfully flushing an accessibility dump.
    // Accept only the explicit success marker for this fresh output path.
    if(!String(error.stdout).includes('dumped to: '+xmlPath)){
      if(/null root node|could not get idle state/i.test(String(error.stderr)))return []
      throw error
    }
  }
  return [...device('shell','cat',xmlPath).matchAll(/<node\s+([^>]+)>/g)].map(([,attrs])=>Object.fromEntries(
    [...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,key,value])=>[key,unescapeAttribute(value)])
  )).filter(node=>node.bounds&&node.bounds!=='[0,0][0,0]')
}
const value=n=>[n.text,n['content-desc']]
const find=(list,r)=>list.find(node=>value(node).some(s=>s&&r.test(s)))
async function until(pattern,name,timeout=28_000){
  const deadline=Date.now()+timeout
  let list=[]
  do{
    list=nodes()
    const failure=find(list,/withResolvers is not a function|此设备的阅读组件暂不可用/)
    if(inQaBook&&failure)throw new Error('PDF runtime compatibility: '+value(failure).filter(Boolean).join(' '))
    const target=find(list,pattern)
    if(target)return target
    await wait(350)
  }while(Date.now()<deadline)
  throw new Error('MuMu did not show '+name)
}
const bounds=str=>[...str.matchAll(/\d+/g)].map(m=>Number(m[0]))
function tap(node){
  const [a,b,c,d]=bounds(node.bounds)
  assert.ok(c>a&&d>b,'UI target has no visible tap bounds')
  device('shell','input','tap',String(Math.round((a+c)/2)),String(Math.round((b+d)/2)))
}
const click=async(re,label)=>{tap(await until(re,label));await wait(420)}
const [width,height]=device('shell','wm','size').trim().split(/\r?\n/).at(-1).match(/(\d+)x(\d+)/).slice(1).map(Number)
const point=(x,y)=>[String(Math.round(x*width)),String(Math.round(y*height))]
const swipe=(x,y,z)=>device('shell','input','swipe',...point(x,y),...point(x,z),'340')
const center=()=>device('shell','input','tap',...point(.50,.47))
const escapePattern=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
function screenshot(name){
  if(!inQaBook)return
  const bytes=command(adb,['-s',serial,'exec-out','screencap','-p'],null)
  writeFileSync(join(artifact,name+'.png'),bytes)
  return bytes
}
async function renderInk(){
  const untilTime=Date.now()+26_000
  while(Date.now()<untilTime){
    const error=find(nodes(),/暂时无法阅读|withResolvers is not a function|重新载入/)
    if(error)throw new Error('MuMu PDF render error: '+value(error).filter(Boolean).join(' '))
    const bytes=screenshot('mumu-pdf-text')
    const ink=pdfFixtureInk(bytes)
    if(ink.count>2400)return ink
    await wait(450)
  }
  throw new Error('PDF fixture bitmap did not render in MuMu.')
}
async function showControls(){
  if(!find(nodes(),/^版式$/)){center();await until(/^版式$/,'reader toolbar')}
}
async function openFixture(title,file){
  const bookLabel=new RegExp('^阅读 '+escapePattern(title)+'$'),fileLabel=new RegExp('^'+escapePattern(file)+'$')
  swipe(.5,.18,.82);await wait(450)
  if(!find(nodes(),bookLabel)){
    const importButton=find(nodes(),/^导入$/)
    if(importButton)tap(importButton)
    await click(/^选取文件/,'Choose files')
    const roots=find(nodes(),/显示根目录|Show roots/i)
    if(!find(nodes(),fileLabel)&&roots){tap(roots);await click(/^(下载|Downloads)$/i,'Downloads')}
    if(!find(nodes(),fileLabel)){
      await click(/^(搜索|Search)$/i,'file search')
      device('shell','input','text',title)
      device('shell','input','keyevent','66')
    }
    await click(fileLabel,'new '+file.split('.').at(-1).toUpperCase()+' fixture')
    const confirm=find(nodes(),/^(选择|打开|Select|Open)$/i)
    if(confirm){tap(confirm);await wait(450)}
    swipe(.5,.18,.82);await wait(480)
  }
  if(!find(nodes(),bookLabel)){
    const search=find(nodes(),/搜索书架|搜索书名或作者/)
    if(search){tap(search);device('shell','input','text',title);device('shell','input','keyevent','4')}
  }
  await click(bookLabel,'imported QA book')
  inQaBook=true
}
try {
  writeFileSync(local,mumuPdf(runId))
  device('push',local,remote)
  console.log(device('install','-r',apk).trim())
  const installed=device('shell','pm','path',packageName).split(/\r?\n/).find(x=>x.startsWith('package:'))?.slice(8)
  assert.ok(installed,'Debug APK was not installed.')
  assert.equal(device('shell','sha256sum',installed).split(/\s+/)[0],localSha)
  trace.sha256=localSha;trace.appVersion=appVersion
  console.log('MuMu '+serial+' · Android '+android+' · '+provider)
  device('shell','am','force-stop',packageName)
  device('shell','am','start','-W','-n',packageName+'/com.aizeek.newsnook.MainActivity')
  await wait(950)
  if(!translationOnly&&!folioOnly&&!storageOnly){
  const entrance=await until(/^(场景(?:，.*)?|打开导航侧边栏)$/,'Scenes or navigation drawer')
  tap(entrance);await wait(480)
  await click(/^书架$/,'Bookshelf from Scenes or navigation drawer')
  ack('Bookshelf entry from the existing navigation UI')
  await wait(600)
  await openFixture(title,file)
  await showControls()
  await click(/^版式$/,'Style')
  if(find(nodes(),/^连续滚动$/))await click(/^连续滚动$/,'Continuous scroll')
  if(find(nodes(),/^自适应$/))await click(/^自适应$/,'Adaptive reading')
  await click(/^关闭面板$/,'Close settings')
  // The default creates a fresh file. A pinned ID is useful when comparing the
  // same sample across APKs and may already have a saved reading position.
  if(process.env.EBOOK_MUMU_FIXTURE_ID){
    await click(/^目录$/,'Contents before initial render')
    const pageInput=nodes().find(node=>node.class==='android.widget.EditText'&&value(node).some(s=>s?.includes('1–3')||s==='页码'))
    assert.ok(pageInput,'Could not locate PDF page-number input.')
    tap(pageInput)
    device('shell','input','keyevent','123')
    device('shell','input','keyevent','67','67','67')
    device('shell','input','text','1')
    await click(/^跳转$/,'Jump to page 1')
  }
  if(find(nodes(),/^版式$/))center()
  const firstInk=await renderInk()
  ack('PDF compatibility and raster content')
  swipe(.50,.70,.36);await wait(550)
  const nextInk=pdfFixtureInk(screenshot('mumu-pdf-scroll'))
  assert.ok(nextInk.count>2400&&nextInk.centerY+75<firstInk.centerY,'the raster page must visibly move during native vertical scrolling')
  trace.scrollPixels=Math.round(firstInk.centerY-nextInk.centerY)
  ack('native vertical PDF gesture')
  await showControls()
  await click(/^目录$/,'Contents')
  await click(/MuMu third page outline/,'third-page PDF outline')
  await until(/^3\s*\/\s*3$/,'third physical page reached, not its embedded label')
  await wait(700)
  ack('PDF outline jumps on Android')
  screenshot('mumu-pdf-third')
  if(find(nodes(),/^版式$/))center()
  device('shell','input','keyevent','4')
  inQaBook=false
  await until(/^书架$/,'single back returns to Bookshelf')
  assert.ok(!find(nodes(),/^版式$|^返回书架$/),'reader was still visible after Android Back')
  ack('single Android Back returns to Bookshelf')

  writeFileSync(epubLocal,await mumuEpub(epubTitle))
  device('push',epubLocal,epubRemote)
  trace.epub=epubFile
  await openFixture(epubTitle,epubFile)
  await showControls()
  await click(/^版式$/,'EPUB layout')
  await click(/^纵向滚动$/,'continuous EPUB reading')
  await click(/^关闭面板$/,'close EPUB layout')
  await until(/^Folio opening$/,'opening chapter visible')
  if(find(nodes(),/^版式$/))center()
  assert.ok(pdfFixtureInk(screenshot('mumu-epub-start')).count<2400,'the second chapter marker must start off screen')
  device('shell','dumpsys','gfxinfo',packageName,'reset')
  let arrived=false
  for(let gesture=1;gesture<=8;gesture++){
    swipe(.52,.76,.29);await wait(400)
    const ink=pdfFixtureInk(screenshot('mumu-epub-boundary'))
    if(ink.count>2400){trace.epubGestures=gesture;trace.epubInkPixels=ink.count;arrived=true;break}
  }
  assert.ok(arrived,'Native touch scrolling must reach EPUB chapter two without a menu or next button.')
  trace.epubGfx=device('shell','dumpsys','gfxinfo',packageName).split(/\r?\n/).filter(line=>/Total frames rendered|Janky frames:|95th percentile:/.test(line))
  ack('native touch continues across EPUB chapters')
  device('shell','input','keyevent','4')
  inQaBook=false
  await until(/^书架$/,'bookshelf after EPUB')
  }
  if(process.env.EBOOK_MUMU_TRANSLATION==='1'||translationOnly)await withMuMuTranslationFixture(device,packageName,async (page,touch)=>{
    const button=name=>page.getByRole('button',{name,exact:typeof name==='string'})
    const tapApp=name=>touch(button(name))
    const toggleTranslation=()=>tapApp('沉浸式翻译')
    const readProof=()=>page.evaluate(()=>window.__readerTranslationProof)
    await tapApp(/^(场景(?:，.*)?|打开导航侧边栏)$/)
    await tapApp('书架')
    await tapApp('阅读 '+epubTitle)
    inQaBook=true
    await page.locator('.bk-reading-prose').first().waitFor()
    if(!await button('版式').isVisible())center()
    await toggleTranslation()
    await tapApp('双语对照')
    await button('同意并翻译').waitFor()
    assert.deepEqual((await readProof()).requests,[])
    screenshot('mumu-ebook-translation-consent')
    await tapApp('同意并翻译')
    await page.locator('[data-bk-translation-line]').first().waitFor()
    const epubText=await page.locator('[data-bk-translation-line]').allTextContents()
    assert.ok(epubText.some(text=>/黎明抵达|山雾之上/.test(text)))
    screenshot('mumu-ebook-translation-bilingual')
    const sent=await readProof()
    assert.equal(sent.route,'CapacitorHttp')
    assert.ok(sent.requests.every(batch=>batch.every(text=>/Folio|observatory|observation/.test(text))))
    await toggleTranslation()
    await tapApp('仅译文')
    await page.locator('[data-bk-translation-line="replace"]').first().waitFor()
    assert.equal((await readProof()).requests.length,sent.requests.length)
    await toggleTranslation()
    await page.getByRole('dialog',{name:'沉浸式翻译'}).waitFor()
    await device('shell','input','keyevent','4')
    await page.locator('dialog.bk-translation-panel').waitFor({state:'detached'})
    assert.equal(await page.locator('.bk-reader').count(),1)
    await device('shell','input','keyevent','4')
    inQaBook=false
    await page.getByRole('heading',{name:'书架',exact:true}).waitFor()
    ack('native EPUB translation, opt-in and content limits, bilingual and translated-only, back stack')

    await tapApp('阅读 '+title)
    inQaBook=true
    await page.locator('.bk-reading-viewport').waitFor()
    if(!await button('版式').isVisible())center()
    await tapApp('版式')
    await click(/^保留原版$/,'Preserve source PDF layout')
    await page.locator('dialog button[aria-pressed=true]').getByText('保留原版',{exact:true}).waitFor({timeout:6500})
    await click(/^关闭面板$/,'Close sheet before continuing PDF')
    await page.locator('dialog.bk-appearance-panel').waitFor({state:'detached'})
    await tapApp('目录')
    await page.getByRole('spinbutton',{name:'页码'}).fill('3')
    await tapApp('跳转')
    await page.locator('canvas[data-presented-page="3"]').waitFor()
    await click(/^沉浸式翻译$|^译读$/,'Fixed PDF translation toolbar')
    await page.getByRole('dialog',{name:'本页译文'}).waitFor()
    await click(/^翻译本页$/,'Translate only the current PDF page')
    await click(/^同意并翻译$/,'Confirm on the local PDF fixture')
    await page.locator('.bk-translation-sheet-text').getByText('从第三页读起',{exact:true}).waitFor()
    assert.ok(await page.locator('canvas[data-presented-page="3"]').count())
    screenshot('mumu-ebook-translation-fixed')
    const beforeScan=(await readProof()).requests.length
    await click(/^关闭面板$/,'Close native PDF translation panel')
    await page.locator('dialog.bk-translation-panel').waitFor({state:'detached'})
    await click(/^目录$/,'Open native PDF jump panel')
    const scanPageInput=page.getByRole('spinbutton',{name:'页码'})
    await scanPageInput.fill('2')
    await scanPageInput.press('Enter')
    await page.locator('dialog.bk-panel[open]').waitFor({state:'detached'})
    await until(/^第\s*2\s*页$/,'actual reading position equals PDF page 2')
    await page.locator('canvas[data-presented-page="2"]').waitFor()
    await click(/^沉浸式翻译$|^译读$/,'Open image-only PDF translation panel')
    await page.getByRole('dialog',{name:'本页译文'}).waitFor()
    await page.getByText(/本处没有可提取的文字/).waitFor()
    trace.translation={provider:'local DeepLX protocol fixture',beforeConsentRequests:0,imageOnlyRequests:(await readProof()).requests.length-beforeScan}
    assert.equal(trace.translation.imageOnlyRequests,0)
    screenshot('mumu-ebook-translation-scan')
    await device('shell','input','keyevent','4')
    await page.locator('dialog.bk-translation-panel').waitFor({state:'detached'})
    await device('shell','input','keyevent','4')
    inQaBook=false
    await page.getByRole('heading',{name:'书架',exact:true}).waitFor()
    ack('native fixed-layout PDF translation and image-only page sends no text')
  })
  if(storageOnly)await withMuMuFolio(device,packageName,async(page,touch)=>{
    const button=name=>page.getByRole('button',{name,exact:typeof name==='string'})
    const appTap=name=>touch(button(name))
    const room=page.locator('.bk-shelf')
    const shelfBook=name=>room.getByRole('button',{name:'阅读 '+name,exact:true})
    if(!await room.isVisible()){
      await appTap(/^(场景(?:，.*)?|打开导航侧边栏)$/)
      await appTap('书架')
    }
    await room.waitFor()
    const prefKey='newsnook:ebook:preference:v1'
    const prior=await page.evaluate(key=>localStorage.getItem(key),prefKey)
    try{
      await appTap('打开书架搜索')
      const shelfSearch=room.getByRole('searchbox',{name:'搜索书架'})
      await shelfSearch.fill(title)
      const fixtureButton=room.locator('.bk-book-open').filter({hasText:title}).filter({hasNotText:epubTitle}).first()
      await fixtureButton.waitFor()
      await fixtureButton.locator('[data-original-cover=true] img').waitFor({timeout:25_000})
      await fixtureButton.locator('img').evaluate(image=>image.decode())
      assert.ok(await fixtureButton.locator('img').evaluate(image=>image.naturalWidth>=24))
      inQaBook=true
      await page.evaluate(()=>{
        const state={seen:false,animation:null,observer:null}
        const find=()=>{
          const leaf=document.querySelector('.bk-reader-loading .bk-signal-leaf')
          if(leaf){state.seen=true;state.animation=getComputedStyle(leaf).animationName}
        }
        state.observer=new MutationObserver(find)
        state.observer.observe(document.body,{subtree:true,childList:true})
        window.ebookOpeningProof=state
      })
      await touch(fixtureButton)
      await showControls()
      await click(/^版式$/,'Open PDF layout settings')
      const stylePanel=page.locator('dialog[open].bk-panel')
      await stylePanel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))))
      await click(/^左右翻页$/,'Select horizontal PDF paging')
      await stylePanel.getByRole('button',{name:'左右翻页',exact:true,pressed:true}).waitFor()
      await click(/^保留原版$/,'Use original PDF layout')
      await stylePanel.getByRole('button',{name:'保留原版',exact:true,pressed:true}).waitFor()
      await click(/^关闭面板$/,'Close PDF layout settings')
      await stylePanel.waitFor({state:'detached'})
      await page.locator('.bk-reading-viewport.bk-fixed:not(.bk-continuous)').waitFor()
      await appTap('目录')
      const picker=page.getByRole('dialog',{name:'目录与导航'})
      await picker.getByRole('spinbutton',{name:'页码'}).fill('2')
      await picker.getByRole('spinbutton',{name:'页码'}).blur()
      await touch(picker.getByRole('button',{name:'跳转',exact:true}))
      await picker.waitFor({state:'detached'})
      await page.waitForFunction(()=>{
        const bounds=document.querySelector('.bk-reading-viewport')?.getBoundingClientRect()
        const page=document.querySelector('.bk-pdf[data-ready=true] canvas[data-presented-page="2"]')?.getBoundingClientRect()
        return bounds&&page&&Math.abs(page.left-bounds.left-(bounds.right-page.right))<3&&
          Math.abs(page.top-bounds.top-(bounds.bottom-page.bottom))<3&&page.height<=bounds.height
      },undefined,{timeout:20_000})
      trace.fitGeometry=await page.locator('.bk-pdf[data-ready=true] canvas[data-presented-page="2"]').evaluate(el=>{
        const page=el.getBoundingClientRect(), view=el.closest('.bk-reading-viewport').getBoundingClientRect()
        return {viewport:[view.width,view.height],pdf:[page.width,page.height],
          left:page.left-view.left,right:view.right-page.right,top:page.top-view.top,bottom:view.bottom-page.bottom}
      })
      screenshot('mumu-pdf-centered')
      trace.readerOpening=await page.evaluate(()=>{
        const state=window.ebookOpeningProof
        state.observer.disconnect()
        return {seen:state.seen,animation:state.animation,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches}
      })
      assert.equal(trace.readerOpening.seen,true,'the actual native reader opens with the Folio loading mark')
      assert.equal(trace.readerOpening.animation,trace.readerOpening.reduced?'none':'bk-folio-leaf')
      ack('Whole PDF page is centered horizontally and vertically in MuMu')
      await appTap('返回书架')
      await room.waitFor()
      inQaBook=false
      if(process.env.EBOOK_MUMU_REAL_COVERS==='1'){
        let validated=0
        for(const term of ['C和指针','原理图','干式变压器','Prompt Engineering Guide']){
          await shelfSearch.fill(term)
          const real=room.locator('.bk-book[data-book-id] .bk-book-open').filter({hasText:term}).first()
          if(!await real.count())continue
          await real.scrollIntoViewIfNeeded()
          const art=real.locator('[data-original-cover=true] img')
          await art.waitFor({timeout:35_000})
          await art.evaluate(image=>image.decode())
          validated++
        }
        assert.ok(validated>=2,'at least two genuine PDFs already in the local library need real cover pixels')
        trace.realPdfCovers=validated
        ack('Existing real PDF covers decoded locally; no user books exported')
      }
      await shelfSearch.fill('')
      writeFileSync(scanLocal,'# '+scanFixture+'\n\nAn original document for Android import.\n')
      device('shell','mkdir','-p',scanDirectory)
      device('push',scanLocal,scanRemote)
      if(process.env.EBOOK_MUMU_SCAN_STRESS==='1'){
        device('shell','mkdir','-p',scanStress)
        device('shell','sh','-c',"'"+'d="'+scanStress+'"; i=0; while [ "$i" -lt 30 ]; do mkdir "$d/$i"; j=0; while [ "$j" -lt 600 ]; do : > "$d/$i/item-$j.tmp"; j=$((j+1)); done; i=$((i+1)); done'+"'")
      }
      await page.evaluate(()=>{
        const samples=[]
        const record=()=>{
          const meter=document.querySelector('.bk-scan-progress[data-visited]')
          if(!meter)return
          const sample={visited:Number(meter.dataset.visited),folders:Number(meter.dataset.folders),found:Number(meter.dataset.found)}
          if(!samples.length||samples[samples.length-1].visited!==sample.visited||samples[samples.length-1].folders!==sample.folders)samples.push(sample)
        }
        const observer=new MutationObserver(record)
        observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-visited','data-folders','data-found']})
        window.ebookScanProof={samples,observer}
      })
      let permissionTested=false
      const start=async()=>{
        await appTap('导入')
        await appTap(/^全盘扫描/)
      }
      await start()
      const explanation=page.getByRole('heading',{name:'在设备上查找电子书',exact:true})
      const authorization=page.getByRole('button',{name:'前往系统授权',exact:true})
      const chooser=page.getByRole('dialog',{name:'扫描结果',exact:true})
      await Promise.race([explanation.waitFor(),chooser.waitFor()])
      if(await explanation.isVisible()){
        const systemLabel=/所有文件访问权限|授予管理所有文件的权限|允许访问所有文件|允许管理所有文件|允许访问权限|允许访问全部文件|All files access|Allow access to manage all files/i
        await touch(authorization)
        await until(systemLabel,'Android special app access settings')
        device('shell','input','keyevent','4')
        await page.getByText('尚未取得共享存储权限。你也可以直接选择文件夹。').waitFor()
        assert.equal(await chooser.count(),0)
        await explanation.waitFor()
        await touch(authorization)
        await until(systemLabel,'Android special app access settings')
        const switchNode=nodes().find(node=>node.package==='com.android.settings'&&node.checkable==='true'&&node.clickable==='true'&&node.checked==='false')
        assert.ok(switchNode,'the OS permission switch is off before explicit action')
        tap(switchNode)
        device('shell','input','keyevent','4')
        permissionTested=true
      }
      await chooser.waitFor({timeout:35_000})
      trace.scanMillis=Number(await chooser.locator('[data-scan-millis]').getAttribute('data-scan-millis'))
      trace.liveScanSamples=await page.evaluate(()=>window.ebookScanProof.samples)
      if(process.env.EBOOK_MUMU_SCAN_STRESS==='1')assert.ok(trace.liveScanSamples.some(p=>p.visited>0),'real Android counter must advance during a larger scan')
      assert.equal(await chooser.getByRole('button',{name:'导入图书',exact:true}).isDisabled(),true,'device scan never selects or imports files by default')
      const query=chooser.getByRole('searchbox',{name:'筛选扫描结果'})
      await query.fill(scanFixture)
      await chooser.getByRole('checkbox',{name:scanFile,exact:true}).waitFor()
      await touch(chooser.getByRole('button',{name:/全选当前列表的 1 本/}))
      await chooser.getByRole('checkbox',{name:scanFile,exact:true,checked:true}).waitFor()
      writeFileSync(scanAddedLocal,'# '+scanAdded+'\n\nA new ebook added after the first scan.\n')
      device('push',scanAddedLocal,scanAddedRemote)
      assert.equal(await chooser.getByRole('checkbox',{name:scanAdded,exact:true}).count(),0)
      await query.blur()
      await touch(chooser.getByRole('button',{name:'重新扫描',exact:true}))
      await chooser.getByRole('checkbox',{name:scanAdded,exact:true,checked:false}).waitFor({timeout:35_000})
      await chooser.getByRole('checkbox',{name:scanFile,exact:true,checked:false}).waitFor()
      trace.rescanMillis=Number(await chooser.locator('[data-scan-millis]').getAttribute('data-scan-millis'))
      inQaBook=true
      screenshot('mumu-folio-scan-filtered')
      inQaBook=false
      await touch(chooser.getByRole('checkbox',{name:scanAdded,exact:true}))
      await chooser.getByRole('checkbox',{name:scanAdded,exact:true,checked:true}).waitFor()
      await touch(chooser.getByRole('button',{name:'导入 1 本图书',exact:true}))
      await chooser.waitFor({state:'detached'})
      await shelfBook(scanAdded.replace(/\.md$/,'')).waitFor({timeout:20_000})
      await page.evaluate(()=>{window.ebookScanProof.observer.disconnect()})
      ack('Live native scan progress, current-result select all, rescan picks up newly added file and clears stale selections')
      trace.androidPermissionPromptExercised=permissionTested
      ack(permissionTested?'Android denied permission, user granted through Settings, selected file discovered and imported':'Android previously granted scan, selected file discovered and imported')
      if(permissionTested){
        device('shell','am','start','-a','android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION','-d','package:'+packageName)
        await until(/所有文件访问权限|授予管理所有文件的权限|All files access|Allow access to manage all files/i,'Android settings to restore initial permission')
        const granted=nodes().find(node=>node.package==='com.android.settings'&&node.checkable==='true'&&node.clickable==='true'&&node.checked==='true')
        assert.ok(granted,'verified grant can be manually removed')
        tap(granted)
        const denied=nodes().find(node=>node.package==='com.android.settings'&&node.checkable==='true'&&node.clickable==='true'&&node.checked==='false')
        assert.ok(denied,'test restores the initial Android permission state')
        device('shell','input','keyevent','4')
        trace.initialAndroidPermissionRestored=true
      }
    } finally {
      await page.evaluate(({key,value})=>{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value)},{key:prefKey,value:prior}).catch(()=>{})
    }
  })
  if(process.env.EBOOK_MUMU_FOLIO==='1'||folioOnly)await withMuMuFolio(device,packageName,async(page,touch)=>{
    const button=name=>page.getByRole('button',{name,exact:typeof name==='string'})
    const appTap=name=>touch(button(name))
    const room=page.locator('.bk-shelf')
    const dock=room.getByRole('navigation',{name:'书房导航'})
    if(!await room.isVisible()){
      await appTap(/^(场景(?:，.*)?|打开导航侧边栏)$/)
      await appTap(/^书架$/)
    }
    await room.waitFor()
    const originalTheme=await room.getAttribute('data-paper-theme')
    const originalPaper=await room.evaluate(el=>getComputedStyle(el).backgroundColor)
    const dark=originalTheme==='dark'
    await appTap(dark?'切换日间主题':'切换夜间主题')
    await page.locator('.bk-shelf[data-paper-theme="'+(dark?'light':'dark')+'"]').waitFor()
    const changedPaper=await room.evaluate(el=>getComputedStyle(el).backgroundColor)
    assert.notEqual(changedPaper,originalPaper,'the physical paper changes with the app theme')
    assert.notEqual(changedPaper,'rgba(0, 0, 0, 0)','the old WebView paints opaque paper')
    await appTap(dark?'切换夜间主题':'切换日间主题')
    await page.locator('.bk-shelf[data-paper-theme="'+originalTheme+'"]').waitFor()
    ack('Folio toolbar switches the app theme on Android')

    await appTap('打开书架搜索')
    await room.getByRole('searchbox',{name:'搜索书架'}).fill(epubTitle)
    await button('阅读 '+epubTitle).waitFor()
    if(await button(epubTitle+' 的选项').count()){
      await appTap(epubTitle+' 的选项')
      await appTap('更换封面样式')
      await appTap('群青')
      await button('阅读 '+epubTitle).locator('[data-cover=navy]').waitFor()
    }
    inQaBook=true
    screenshot('mumu-folio-shelf')
    await appTap('阅读 '+epubTitle)
    await page.locator('.bk-reader .bk-reading-prose').first().waitFor()
    await showControls()
    await appTap('查找')
    const findPanel=page.getByRole('dialog',{name:'查找正文',exact:true})
    const findField=findPanel.getByRole('searchbox',{name:'查找正文'})
    await findPanel.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))))
    await touch(findField)
    await page.locator('dialog[open] input[aria-label="查找正文"]:focus').waitFor()
    const focused=await findField.evaluate(el=>({
      outline:getComputedStyle(el).outlineStyle,
      frame:getComputedStyle(el.closest('.bk-search')).borderTopColor,
    }))
    assert.equal(focused.outline,'none','MuMu: no inner search outline')
    screenshot('mumu-reader-find-focus')
    device('shell','input','text','observatory')
    await findPanel.getByRole('button',{name:/observatory/}).first().waitFor()
    const clearFind=findPanel.getByRole('button',{name:'清除搜索'})
    await touch(clearFind)
    await clearFind.waitFor({state:'detached'})
    assert.equal(await findField.inputValue(),'')
    await page.locator('dialog[open] input[aria-label="查找正文"]:focus').waitFor()
    await findField.blur()
    assert.notEqual(await findField.evaluate(el=>getComputedStyle(el.closest('.bk-search')).borderTopColor),focused.frame)
    await touch(findPanel.getByRole('button',{name:'关闭面板'}))
    await findPanel.waitFor({state:'detached'})
    ack('Native reader search has one focus frame, editable text and a single clear action')
    await click(/^标记/,'Reader bookmarks and notes toolbar')
    await click(/^新笔记$/,'New note')
    const draft='MuMu Folio '+Date.now()+' 手记'
    await page.getByRole('textbox',{name:'笔记',exact:true}).fill(draft)
    await page.getByRole('textbox',{name:'笔记',exact:true}).blur()
    await click(/^保存笔记$/,'Save native note')
    await page.locator('dialog.bk-panel[open]').waitFor({state:'detached'})
    await click(/^返回书架$/,'Back from the actual reader')
    await page.locator('.bk-reader').waitFor({state:'detached'})
    await click(/^笔记$/,'Open the bookshelf note archive')
    const notes=room.locator('.bk-notebook')
    await notes.waitFor()
    const query=notes.getByRole('searchbox',{name:'搜索笔记、摘录或书名'})
    await query.fill(draft)
    const card=notes.locator('.bk-note-card').filter({hasText:draft}).first()
    await card.getByText(draft,{exact:true}).waitFor()
    await touch(card.getByRole('button',{name:'编辑笔记',exact:true}))
    await page.getByRole('textbox',{name:'笔记',exact:true}).fill(draft+' · 已校对')
    await page.getByRole('textbox',{name:'笔记',exact:true}).blur()
    await click(/^保存笔记$/,'Save edited note')
    await page.getByRole('dialog',{name:'编辑笔记',exact:true}).waitFor({state:'detached'})
    await card.getByText(draft+' · 已校对',{exact:true}).waitFor()
    screenshot('mumu-folio-notes')
    await touch(card.getByRole('button',{name:/回到原文/}))
    await page.locator('.bk-reader .bk-reading-prose').first().waitFor()
    assert.equal(await page.locator('.bk-reader').getAttribute('aria-label'),'阅读 '+epubTitle)
    screenshot('mumu-folio-reader')
    device('shell','input','keyevent','4')
    await notes.waitFor()
    await query.fill(draft)
    const currentCard=notes.locator('.bk-note-card').filter({hasText:draft+' · 已校对'}).first()
    await touch(currentCard.getByRole('button',{name:'删除笔记',exact:true}))
    await appTap('确认删除')
    await currentCard.waitFor({state:'detached'})
    inQaBook=false
    ack('Folio paper jacket, search, create and edit a note, jump to source, remove with confirmation on Android')
  })
} catch(error){
  screenshot('mumu-failure')
  trace.failure=error instanceof Error?error.message:String(error)
  throw error
} finally {
  writeFileSync(join(artifact,'mumu-check.json'),JSON.stringify(trace,null,2)+'\n')
  // Only remove the exact synthetic download created above. Never clear the app or touch unrelated files.
  try{
    if(storageOnly&&process.env.EBOOK_MUMU_SCAN_STRESS==='1')device('shell','sh','-c',"'"+'d="'+scanStress+'"; for x in "$d"/[0-9]*; do [ -d "$x" ] && rm -f "$x"/item-*.tmp && rmdir "$x"; done; rmdir "$d"'+"'")
    device('shell','rm','-f',remote,epubRemote,xmlPath,scanRemote,scanAddedRemote)
    if(storageOnly)device('shell','rmdir',scanDirectory)
  }catch{}
  console.log('MuMu evidence: '+artifact)
}
