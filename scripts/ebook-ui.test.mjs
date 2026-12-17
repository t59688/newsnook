import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'
import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'

const scratch = await mkdtemp(join(tmpdir(),'newsnook-ebook-test-'))
const title='潮汐档案'
const fixture=async()=>{
  const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false})
  const box='<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  const packageDoc='<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>'+title+'</dc:title><dc:creator>测试出版社</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/><item id="chapterA" href="a.xhtml" media-type="application/xhtml+xml"/><item id="chapterB" href="b.xhtml" media-type="application/xhtml+xml"/><item id="photo" href="picture.png" media-type="image/png" properties="cover-image"/></manifest><spine><itemref idref="chapterA"/><itemref idref="chapterB"/></spine></package>'
  const nav='<html><body><nav epub:type="toc"><ol><li><a href="a.xhtml">潮水开始</a></li><li><a href="b.xhtml#end">潮汐尾声</a></li></ol></nav></body></html>'
  const text='潮汐在凌晨前回到石岸。港口还有一盏灯，最后一辆电车沿坡道驶离。'
  await zip.add('mimetype',new TextReader('application/epub+zip'),{level:0})
  for(const [path,doc] of Object.entries({
    'META-INF/container.xml':box,'OPS/book.opf':packageDoc,'OPS/nav.xhtml':nav,
    'OPS/a.xhtml':'<html><body><h1>潮水开始</h1><p>在这里记录潮汐。</p><figure><img src="picture.png" alt="内嵌插图"><figcaption>测试图注</figcaption></figure>'+('<p>'+text+'</p>').repeat(42)+'</body></html>',
    'OPS/b.xhtml':'<html><body><h1 id="end">潮汐尾声</h1><p>灯塔转过最后一圈。</p><script>window.privateBookCode = true</script><img src="https://ebook-canary.invalid/blocked.png"><a href="a.xhtml">返回第一章</a></body></html>',
  }))await zip.add(path,new TextReader(doc))
  await zip.add('OPS/picture.png',new Uint8ArrayReader(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAAm0lEQVR4nO3SMRHAIAAEQYglNKEWU1EAZ2C3/e7m59lrcPc9NgRqHhQECgIFgYJAQaAgUBAoCBQECgIFgYJA4+0HjbwB4/e7OUkAAAAASUVORK5CYII=','base64')))
  return Buffer.from(await zip.close())
}
function tinyPdf(extra=0){
  const stream=(text)=>{const body='BT /F1 26 Tf 42 730 Td ('+text+') Tj ET';return '<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream'}
  const picture='q 260 0 0 200 35 400 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID EF7633EF7633EF7633EF7633> EI Q'
  const streamBody=body=>'<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream'
  const defs=[
    '<< /Type /Catalog /Pages 2 0 R /Outlines 8 0 R /PageLabels << /Nums [0 << /S /A >> 2 << /S /R >> 3 << /S /D >>] >> >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R 10 0 R 12 0 R] /Count 4 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    streamBody([
      'BT /F1 26 Tf 42 730 Td (First PDF test page) Tj ET',
      'BT /F1 14 Tf 42 673 Td (The night train left exactly as the harbor lights went out.) Tj ET',
      'BT /F1 14 Tf 42 650 Td (From the window, the river looked like a margin of unprinted paper.) Tj ET',
      'BT /F1 14 Tf 42 606 Td (I folded the map and wrote down the names of the stations.) Tj ET',
      'BT /F1 14 Tf 42 583 Td (By morning, the first ferry would bring us back to the city.) Tj ET',
      'BT /F1 14 Tf 42 539 Td (There is a kind of quiet that only belongs to the last page.) Tj ET',
    ].join('\n')),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    stream('Second PDF electronic page'),
    '<< /Type /Outlines /First 9 0 R /Last 9 0 R /Count 1 >>',
    '<< /Title (PDF outline target) /Parent 8 0 R /Dest [6 0 R /Fit] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << >> /Contents 11 0 R >>',
    streamBody(picture),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 13 0 R >>',
    streamBody('BT /F1 26 Tf 42 730 Td (Photo and electronic text) Tj ET\n'+picture),
  ]
  if(extra){
    const pages=['3 0 R','6 0 R','10 0 R','12 0 R']
    for(let n=0;n<extra;n++){
      const id=defs.length+1
      pages.push(id+' 0 R')
      defs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents '+(id+1)+' 0 R >>',stream('PDF archive folio '+(n+5)))
    }
    defs[1]='<< /Type /Pages /Kids ['+pages.join(' ')+'] /Count '+pages.length+' >>'
  }
  let doc='%PDF-1.7\n', offset=[0]
  defs.forEach((object,i)=>{offset.push(Buffer.byteLength(doc));doc+=(i+1)+' 0 obj\n'+object+'\nendobj\n'})
  const table=Buffer.byteLength(doc)
  doc+='xref\n0 '+offset.length+'\n0000000000 65535 f \n'+offset.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
  doc+='trailer\n<< /Root 1 0 R /Size '+offset.length+' >>\nstartxref\n'+table+'\n%%EOF'
  return Buffer.from(doc)
}
const pdf=tinyPdf(), epub=await fixture()
const child=join(scratch,'scan','nested')
await mkdir(child,{recursive:true})
await writeFile(join(child,'山间来信.txt'),'第一章 山间来信\n树、流水和有风的夜晚。')
await writeFile(join(child,'unsupported.bin'),'ignore me')
const production=process.env.EBOOK_TEST_PRODUCTION==='1'
const server=production
  ? await preview({preview:{port:0,host:'127.0.0.1'},logLevel:'error'})
  : await createServer({server:{port:0,host:'127.0.0.1'},logLevel:'error'})
let browser, page
try {
  if(!production)await server.listen()
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_AGENT_CHROMIUM||undefined})
  page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'})
  const bugs=[], canaries=[]
  page.on('pageerror',err=>{bugs.push(err.message);console.error(err.stack??err.message)})
  page.on('dialog',dialog=>{bugs.push('Default browser dialog: '+dialog.type());void dialog.dismiss()})
  const cdp=await page.context().newCDPSession(page)
  const touch=async(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))})
  const swipe=async (dx)=>{
    const from=dx<0?305:75
    await touch('touchStart',[[from,360]])
    for(let i=1;i<=5;i++){await touch('touchMove',[[from+dx*i/5,360]]);await page.waitForTimeout(20)}
    await touch('touchEnd',[])
  }
  await page.route('https://ebook-canary.invalid/**',route=>{canaries.push(route.request().url());return route.abort()})
  if(process.env.EBOOK_TEST_PDF_WORKER_FAILURE==='1')await page.addInitScript(()=>{
    const WorkerNative=window.Worker
    window.Worker=class extends WorkerNative {
      constructor(url,options){
        if(String(url).includes('pdfCompatWorker'))throw new DOMException('PDF Worker disabled by test','NotSupportedError')
        super(url,options)
      }
    }
  })
  await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/rss+xml',body:'<rss version="2.0"><channel><title>Book test</title></channel></rss>'}))
  const translationCalls=[]
  let failTranslation=false
  await page.route('https://translation-fixture.invalid/v2',async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'*'}})
    const request=route.request().postDataJSON()
    translationCalls.push(request)
    const headers={'Access-Control-Allow-Origin':'*'}
    if(failTranslation)return route.fulfill({status:429,headers,json:{error:{message:'rate limit fixture secret'}}})
    return route.fulfill({status:200,headers,json:{data:{translations:request.q.map(text=>({translatedText:'译 · '+text}))}}})
  })
  await page.addInitScript(()=>{
    if(!localStorage.getItem('newsnook:preferences'))localStorage.setItem('newsnook:preferences',JSON.stringify({
      translation:{provider:'google',sourceLanguage:'auto',targetLanguage:'zh-Hans',translateFeed:false,
        cloud:{google:{apiKey:'qa-placeholder',endpoint:'https://translation-fixture.invalid/v2'}}},
    }))
    if(!localStorage.getItem('newsnook:reading-history:v1'))localStorage.setItem('newsnook:reading-history:v1',JSON.stringify({version:1,items:[{kind:'linuxdo',key:'linuxdo:42',origin:'linuxdo',title:'阅读记录焦点回归',sourceLabel:'Linux.do',readAt:Date.now(),firstReadAt:Date.now(),visits:1,topicId:42,slug:'qa-focus'}]}))
    for(const key of ['splash-seen','tour-seen','scheme-onboarding-seen','sync-onboarding-seen'])
      localStorage.setItem('newsnook:'+key,'true')
  })
  if(process.env.EBOOK_LEGACY_PROMISE==='1')await page.addInitScript(()=>{delete Promise.withResolvers})
  await page.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'})
  const tabbar=page.locator('[data-surface="tabbar"]')
  const books=async()=>{
    assert.equal(await tabbar.locator('li').count(),3,'Tab layout keeps precisely three bottom destinations/actions')
    assert.equal(await tabbar.getByRole('button',{name:'书架',exact:true}).count(),0)
    await tabbar.getByRole('button',{name:/^场景，/}).click()
    const scenes=page.getByRole('dialog',{name:'切换场景'})
    await scenes.getByRole('button',{name:'书架',exact:true}).click()
    await scenes.waitFor({state:'detached'})
  }
  const selectAppScheme=async(label,scheme)=>{
    await tabbar.getByRole('button',{name:'我的',exact:true}).click()
    await page.getByRole('button',{name:/^外观/}).click()
    await page.getByRole('button',{name:'选择'+label+'风格',exact:true}).click()
    await page.waitForFunction(id=>document.documentElement.dataset.scheme===id,scheme)
    await page.getByRole('button',{name:/^返回/}).first().click()
  }
  const expectAppColors=async(locator,{accent=true,raised=false,prop='backgroundColor'}={})=>{
    const colors=await locator.evaluate((el,{raised,prop})=>{
      const probe=document.createElement('span')
      probe.style.backgroundColor=raised?'var(--color-ink-raised)':'var(--color-ink)'
      probe.style.color='var(--color-cinnabar-fg)'
      document.body.append(probe)
      const actual=getComputedStyle(el)
      const result={surface:actual[prop],expected:getComputedStyle(probe).backgroundColor,
        accent:actual.getPropertyValue('--bk-accent').trim(),globalAccent:getComputedStyle(document.documentElement).getPropertyValue('--color-cinnabar-fg').trim()}
      probe.remove()
      return result
    },{raised,prop})
    assert.equal(colors.surface,colors.expected,'Folio surface must use the active App palette')
    if(accent)assert.equal(colors.accent,colors.globalAccent,'Folio accent must use the active App palette')
    return colors
  }
  await tabbar.getByRole('button',{name:'我的',exact:true}).click()
  await page.getByRole('button',{name:/最近阅读/}).click()
  const historyInput=page.getByRole('searchbox',{name:'搜索标题、来源和摘要'})
  const historyFrame=page.locator('.history-archive-search')
  const historyBorder=await historyFrame.evaluate(el=>getComputedStyle(el).borderTopColor)
  await historyInput.fill('焦点回归')
  await historyInput.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await historyInput.evaluate(el=>getComputedStyle(el).outlineStyle),'none','history search uses its outer focus border')
  await page.waitForFunction(before=>getComputedStyle(document.querySelector('.history-archive-search')).borderTopColor!==before,historyBorder)
  await historyFrame.getByRole('button',{name:'清除搜索',exact:true}).click()
  assert.equal(await historyInput.inputValue(),'')
  assert.equal(await historyInput.evaluate(el=>document.activeElement===el),true)
  await page.getByRole('button',{name:/返回/}).first().click()
  await page.getByRole('button',{name:'本地搜索',exact:true}).click()
  const localSearch=page.getByRole('searchbox',{name:'搜索标题、摘要或来源'})
  await localSearch.fill('焦点回归')
  assert.equal(await localSearch.evaluate(el=>getComputedStyle(el).outlineStyle),'none','standalone local search does not add an outer focus ring')
  await page.getByRole('button',{name:'清空搜索',exact:true}).click()
  assert.equal(await localSearch.inputValue(),'')
  assert.equal(await localSearch.evaluate(el=>document.activeElement===el),true)
  await page.getByRole('button',{name:/返回/}).first().click()
  await page.getByRole('button',{name:/^关注动态/}).click()
  await page.getByRole('button',{name:'选择关注信源',exact:true}).click()
  const watchInput=page.getByRole('searchbox',{name:'搜索关注信源'})
  await watchInput.fill('焦点回归')
  assert.equal(await watchInput.evaluate(el=>getComputedStyle(el).outlineStyle),'none','source-watch search uses its outer focus border')
  await page.locator('.sw-search').getByRole('button',{name:'清除搜索',exact:true}).click()
  assert.equal(await watchInput.inputValue(),'')
  assert.equal(await watchInput.evaluate(el=>document.activeElement===el),true)
  await page.getByRole('button',{name:/返回/}).first().click()
  console.log('App search focus: reading history, local search and watched sources: PASS')
  await selectAppScheme('竹青','celadon')
  await books()
  await page.getByRole('heading',{name:'把想读的书放在这里',exact:true}).waitFor()
  const celadon=await expectAppColors(page.locator('.bk-shelf'))
  await page.getByRole('button',{name:'退出书架',exact:true}).click()
  await tabbar.getByRole('button',{name:'我的',exact:true}).waitFor()
  assert.equal(await tabbar.getByRole('button',{name:'我的',exact:true}).getAttribute('aria-current'),'page')
  await selectAppScheme('群青','pearl')
  await books()
  await page.getByRole('heading',{name:'把想读的书放在这里',exact:true}).waitFor()
  const pearl=await expectAppColors(page.locator('.bk-shelf'))
  assert.notEqual(celadon.surface,pearl.surface,'changing the real App preset must repaint the existing Folio shelf')
  assert.notEqual(celadon.accent,pearl.accent,'changing the real App preset must recolor Folio controls')
  for(const width of [320,360,768,1120,390]){
    await page.setViewportSize({width,height:844})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,'no bookshelf overflow at '+width)
    assert.ok((await page.getByRole('button',{name:'选取文件',exact:true}).boundingBox()).height>=44)
    assert.ok((await page.locator('.bk-shelf-head').boundingBox()).height<57,'bookshelf compact header at '+width)
  }
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-empty.png')})
  const picker=page.locator('input[type=file]:not([webkitdirectory])')
  await picker.setInputFiles([
    {name:'潮汐档案.epub',mimeType:'application/epub+zip',buffer:epub},
    {name:'版式实验.pdf',mimeType:'application/pdf',buffer:pdf},
    {name:'读书地图.md',mimeType:'text/markdown',buffer:Buffer.from('# 中文目录\n\n走过河岸，记下世界。\n\n## 第二节 路径\n\n山间文件测试。')},
  ])
  await page.getByRole('button',{name:'阅读 潮汐档案',exact:true}).waitFor()
  await page.getByRole('button',{name:'阅读 潮汐档案',exact:true}).locator('img').waitFor()
  assert.equal(await page.getByRole('button',{name:'阅读 潮汐档案',exact:true}).locator('[data-original-cover=true]').count(),1)
  await page.getByRole('button',{name:'阅读 版式实验',exact:true}).waitFor()
  await page.getByRole('button',{name:'阅读 读书地图',exact:true}).waitFor()
  const electronicCover=page.getByRole('button',{name:'阅读 版式实验',exact:true}).locator('[data-original-cover=true] img')
  await electronicCover.waitFor({timeout:10_000})
  await electronicCover.evaluate(image=>image.decode())
  assert.ok(await electronicCover.evaluate(image=>image.naturalWidth>=24),'text/vector-only first pages also generate real PDF covers')
  await page.locator('input[webkitdirectory]').setInputFiles(join(scratch,'scan'))
  const discovery=page.getByRole('dialog',{name:'扫描结果',exact:true})
  await discovery.waitFor()
  await expectAppColors(discovery)
  await discovery.waitFor()
  assert.equal(await discovery.getByText('unsupported.bin').count(),0)
  assert.equal(await discovery.getByRole('button',{name:'导入图书',exact:true}).isDisabled(),true)
  await discovery.getByRole('button',{name:/全选当前列表的 1 本/}).click()
  await discovery.getByRole('checkbox',{name:'山间来信.txt',checked:true}).waitFor()
  await discovery.getByRole('button',{name:'取消当前列表的选择'}).click()
  await discovery.getByRole('checkbox',{name:'山间来信.txt',checked:false}).waitFor()
  await discovery.getByRole('button',{name:/全选当前列表的 1 本/}).click()
  await discovery.getByRole('button',{name:'导入 1 本图书',exact:true}).click()
  await page.getByRole('button',{name:'阅读 山间来信',exact:true}).waitFor()
  await picker.setInputFiles({name:'another_name.epub',mimeType:'application/epub+zip',buffer:epub})
  await page.getByText('已跳过 1 份重复文件',{exact:true}).waitFor()
  assert.equal(await page.locator('.bk-book-grid .bk-book').count(),4)
  await page.getByRole('button',{name:'潮汐档案 的选项',exact:true}).click()
  await page.getByRole('button',{name:'加入收藏',exact:true}).click()
  await page.getByRole('button',{name:'收藏',exact:true}).click()
  assert.equal(await page.locator('.bk-book-grid .bk-book').count(),1)
  await page.getByRole('button',{name:'全部',exact:true}).click()
  await page.getByRole('button',{name:/书架排序/}).click()
  await page.getByRole('button',{name:/按书名排列/}).click()
  await page.getByRole('button',{name:'书架排序：按书名'}).waitFor()
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-shelf.png')})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
  console.log('mobile entry, bulk import, folder scope, dedupe, favorites: PASS')

  if(await page.locator('html[data-theme=light]').count()){
    await page.getByRole('button',{name:'切换夜间主题',exact:true}).click()
    await page.locator('html[data-theme=dark] .bk-shelf').waitFor()
  }
  const readerModule=/\/assets\/BookReader-[^/]+\.js$|\/features\/ebook\/BookReader\.tsx(?:\?|$)/
  let letReaderLoad
  const gate=new Promise(resolve=>{letReaderLoad=resolve})
  await page.route(readerModule,async route=>{await gate;await route.continue()})
  await page.getByRole('button',{name:'阅读 潮汐档案',exact:true}).click()
  const bookLoader=page.getByRole('status',{name:'正在打开 潮汐档案',exact:true})
  await bookLoader.waitFor()
  assert.equal(await bookLoader.locator('.bk-signal-leaf').evaluate(el=>getComputedStyle(el).animationName),'bk-folio-leaf')
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-book-opening.png')})
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal(await bookLoader.locator('.bk-signal-leaf').evaluate(el=>getComputedStyle(el).animationName),'none')
  await page.emulateMedia({reducedMotion:'no-preference'})
  letReaderLoad(); await page.unroute(readerModule)
  await page.locator('.bk-reading-prose img[alt="内嵌插图"]').waitFor()
  await bookLoader.waitFor({state:'detached'})
  const proseScroller=page.locator('.bk-reading-viewport[data-flow=continuous]')
  await proseScroller.locator('[data-book-section="1"]').getByRole('heading',{name:'潮汐尾声'}).waitFor()
  // Finish the initial position restore before setting the chapter-boundary offset.
  await page.waitForTimeout(100)
  await proseScroller.evaluate(e=>{
    const first=e.querySelector('[data-book-section="0"]')
    e.scrollTop=first.offsetTop+first.offsetHeight
  })
  await page.waitForFunction(()=>document.querySelector('.bk-reader-page')?.textContent==='2 / 2')
  const section2=proseScroller.locator('[data-book-section="1"]')
  const coords=await section2.boundingBox(), viewportRect=await proseScroller.boundingBox()
  assert.ok(coords.y<viewportRect.y+viewportRect.height&&coords.y+coords.height>viewportRect.y,'continuous EPUB reaches the next chapter by scrolling alone')
  await page.getByRole('button',{name:'目录',exact:true}).click()
  await page.getByRole('button',{name:/潮水开始/}).click()
  await page.waitForFunction(()=>document.querySelector('.bk-reader-page')?.textContent==='1 / 2')
  await page.getByRole('button',{name:'版式',exact:true}).click()
  await page.getByRole('button',{name:'左右翻页',exact:true}).click()
  await page.getByRole('button',{name:'关闭面板',exact:true}).click()
  assert.ok(await page.locator('html[data-theme=dark] .bk-reader').count())
  assert.ok(await page.locator('[data-flow=pages]').count())
  await page.getByRole('button',{name:'向后翻页',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.bk-reading-viewport')?.scrollLeft>10)
  await page.context().setOffline(true)
  await page.getByRole('button',{name:'目录',exact:true}).click()
  await page.getByRole('button',{name:/潮汐尾声/}).click()
  await page.locator('.bk-reading-prose h1').getByText('潮汐尾声').waitFor()
  assert.equal(await page.evaluate(()=>window.privateBookCode),undefined)
  assert.deepEqual(canaries,[])
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const originalPane=await page.locator('.bk-reading-viewport').boundingBox()
  const paragraph=page.locator('.bk-reading-prose p').first()
  await paragraph.evaluate(e=>{
    const range=document.createRange();range.selectNodeContents(e)
    const selection=document.getSelection();selection.removeAllRanges();selection.addRange(range)
  })
  await page.getByRole('button',{name:'划线',exact:true}).waitFor()
  assert.equal((await page.locator('.bk-reading-viewport').boundingBox()).height,originalPane.height,'annotation tools must not reflow the selected page')
  await page.getByRole('button',{name:'划线',exact:true}).click()
  await page.locator('mark[data-ebook-mark]').getByText('灯塔转过最后一圈。').waitFor()
  await page.getByRole('button',{name:'添加当前书签',exact:true}).click()
  await page.getByRole('button',{name:/标记/}).click()
  await page.getByRole('button',{name:'新笔记',exact:true}).click()
  await page.getByRole('textbox',{name:'笔记',exact:true}).fill('一份保存在本机的笔记')
  await page.getByRole('button',{name:'保存笔记',exact:true}).click()
  await page.getByRole('button',{name:'查找',exact:true}).click()

  const findInput=page.getByPlaceholder('输入文字或词组')
  await findInput.evaluate(el=>el.focus())
  const focusStyle=await findInput.evaluate(el=>{
    const input=getComputedStyle(el), field=getComputedStyle(el.closest('.bk-search'))
    return {active:document.activeElement===el,outline:input.outlineStyle,width:input.outlineWidth,ownBorder:input.borderTopWidth,field:field.borderTopColor,ink:input.caretColor}
  })
  if(process.env.EBOOK_SCREENSHOTS)await page.locator('.bk-panel[open]').screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'reader-find-focus.png')})
  assert.equal(focusStyle.active,true,'the reading search is ready to type')
  assert.equal(focusStyle.outline,'none','the reading search must not draw a second, inner focus outline: '+JSON.stringify(focusStyle))
  assert.equal(focusStyle.ownBorder,'0px','only the outer surface owns the search border')
  const searchFrame=page.locator('.bk-panel[open] .bk-search')
  const activeBorder=await searchFrame.evaluate(el=>getComputedStyle(el).borderTopColor)
  await findInput.blur()
  assert.notEqual(await searchFrame.evaluate(el=>getComputedStyle(el).borderTopColor),activeBorder,'the outer field indicates focus')
  await findInput.fill('灯塔')
  assert.equal(await page.locator('.bk-panel[open]').getByRole('button',{name:'清除搜索',exact:true}).count(),1)
  await page.keyboard.press('Tab')
  assert.equal(await page.locator('.bk-panel[open] .bk-search-clear').evaluate(el=>document.activeElement===el&&getComputedStyle(el).outlineStyle==='solid'),true,'the clear button has its own keyboard focus')
  await page.keyboard.press('Enter')
  assert.equal(await findInput.inputValue(),'')
  assert.equal(await findInput.evaluate(el=>document.activeElement===el),true,'clear restores typing focus')
  await page.emulateMedia({forcedColors:'active'})
  assert.equal(await searchFrame.evaluate(el=>getComputedStyle(el).outlineStyle),'solid','forced-colors users retain a focus indicator')
  await page.emulateMedia({forcedColors:'none'})
  await findInput.fill('灯塔')
  await page.getByRole('button',{name:/灯塔转过/}).click()
  await page.locator('mark[data-ebook-mark=search]').waitFor()
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-reader.png')})
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  await page.context().setOffline(false)
  await page.reload({waitUntil:'domcontentloaded'})
  await books()
  await page.getByRole('button',{name:'阅读 潮汐档案',exact:true}).click()
  await page.locator('.bk-reading-prose h1').getByText('潮汐尾声').waitFor()
  assert.ok(await page.locator('html[data-theme=dark] .bk-reader').count())
  await page.getByRole('button',{name:/标记/}).click()
  await page.getByText('一份保存在本机的笔记',{exact:true}).waitFor()
  const nativeDownload=page.waitForEvent('download')
  await page.getByRole('button',{name:'导出摘录',exact:true}).click()
  assert.match((await nativeDownload).suggestedFilename(),/潮汐档案.*\.md/)
  await page.getByRole('button',{name:'关闭面板',exact:true}).click()
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  console.log('EPUB resources, TOC, paged flow, night contrast, selection, notes, search, restore, export: PASS')

  // Hold the real PDF.js worker's first two page requests, not the whole book module.
  // This distinguishes a ready session from the first painted page and an offscreen prefetch.
  await page.evaluate(()=>{
    const original=Worker.prototype.postMessage,pending=new Map(),hold=new Set([0,1])
    Worker.prototype.postMessage=function(data,...args){
      const index=data?.data?.pageIndex
      if(data?.action==='GetPage'&&hold.has(index)){
        const messages=pending.get(index)??[]
        messages.push(()=>original.call(this,data,...args));pending.set(index,messages)
        return
      }
      return original.call(this,data,...args)
    }
    window.pdfPageGate={
      pending:index=>pending.has(index),
      release(index){hold.delete(index);for(const send of pending.get(index)??[])send();pending.delete(index)},
      restore(){for(const index of [...hold])this.release(index);Worker.prototype.postMessage=original;delete window.pdfPageGate},
    }
  })
  await page.getByRole('button',{name:'阅读 版式实验',exact:true}).click()
  const bookPage=page.locator('.bk-reading-viewport')
  const style=()=>page.getByRole('button',{name:'版式',exact:true})
  const closePanel=()=>page.getByRole('button',{name:'关闭面板',exact:true}).click()
  const checkReaderTool=async(title,shot)=>{
    const panel=page.getByRole('dialog',{name:title,exact:true})
    await panel.waitFor()
    await panel.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))))
    const geometry=await panel.evaluate(el=>({
      fit:el.classList.contains('bk-reader-tools-panel')&&el.scrollWidth<=el.clientWidth+2&&el.getBoundingClientRect().width<=innerWidth,
      close:el.querySelector('header button').getBoundingClientRect().height,
      visible:el.getBoundingClientRect().height>110&&el.getBoundingClientRect().bottom<=innerHeight+2,
    }))
    assert.equal(geometry.fit&&geometry.visible,true,title+' stays within the actual viewport '+JSON.stringify(geometry))
    assert.ok(geometry.close>=44,title+' has a full-size close target')
    await expectAppColors(panel)
    if(process.env.EBOOK_TOOL_SHOTS)await page.screenshot({path:join(process.env.EBOOK_TOOL_SHOTS,shot+'.png'),animations:'disabled',timeout:9000})
    return panel
  }
  const originalPdf=page.locator('.bk-pdf[data-ready=true]')
  const reflow=page.locator('.bk-pdf-prose')
  const stream=bookPage.locator('.bk-pdf-stream')
  await page.waitForFunction(()=>window.pdfPageGate?.pending(0),undefined,{timeout:12000})
  const pdfOpening=page.getByRole('status',{name:'正在打开 版式实验',exact:true})
  assert.equal(await pdfOpening.count(),1,'initial animated opening must persist until the first real PDF page is ready')
  assert.equal(await stream.getByRole('status').count(),0,'neighbouring pages must not announce their own loading states')
  await page.evaluate(()=>window.pdfPageGate.release(0))
  await stream.getByText('First PDF test page',{exact:true}).waitFor({timeout:25000})
  await pdfOpening.waitFor({state:'detached'})
  assert.equal(await stream.locator('[data-pdf-section="0"]').getAttribute('aria-label'),'第 1 页')
  assert.equal(await page.locator('.bk-reader-page').textContent(),'1 / 4')
  assert.equal(await stream.locator('.bk-stream-folio').count(),0,'continuous paper has no app-added folio text or source page label')
  assert.equal(await stream.getByRole('status').count(),0,'an offscreen page may still be loading without visible noise')
  assert.equal(await bookPage.getAttribute('data-flow'),'continuous')
  assert.ok(parseInt(await stream.getAttribute('data-mounted-pdf-pages'))<=8)
  const vertical=async(dx)=>{
    const from=dx<0?650:260
    await touch('touchStart',[[190,from]])
    for(let i=1;i<=10;i++){await touch('touchMove',[[190,from+dx*i/10]]);await page.waitForTimeout(24)}
    await touch('touchEnd',[])
  }
  await vertical(-440)
  await page.waitForFunction(()=>document.querySelector('.bk-reading-viewport')?.scrollTop>230)
  const pageTwo=stream.locator('[data-pdf-section="1"]')
  await page.waitForFunction(()=>{const v=document.querySelector('.bk-reading-viewport'),t=v?.querySelector('[data-pdf-section="1"]')?.getBoundingClientRect();return t&&t.top<v.getBoundingClientRect().bottom&&t.bottom>v.getBoundingClientRect().top})
  const pendingPage=stream.getByRole('status',{name:'正在准备页面',exact:true})
  await pendingPage.waitFor({timeout:4500})
  assert.equal(await pendingPage.count(),1)
  assert.equal(await pendingPage.textContent(),'','the only visible indicator is a quiet paper mark, not a page-number message')
  await page.evaluate(()=>window.pdfPageGate.restore())
  await pageTwo.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await pendingPage.waitFor({state:'detached'})
  console.log('PDF physical page numbering, first-paint progress and silent prefetch: PASS')
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-continuous.png')})
  await vertical(-440)
  await stream.locator('[data-pdf-section="2"] .bk-pdf[data-ready=true] canvas').waitFor()
  await style().click()
  await checkReaderTool('阅读设置','settings-paper')
  await expectAppColors(page.locator('.bk-reader'))
  await page.getByRole('button',{name:'柔和底色',exact:true}).click()
  await page.locator('.bk-reader[data-body-surface=raised]').waitFor()
  await expectAppColors(bookPage,{raised:true})
  await expectAppColors(page.getByRole('dialog',{name:'阅读设置'}))
  await page.getByRole('button',{name:'应用底色',exact:true}).click()
  await page.getByRole('button',{name:'亮度与手势',exact:true}).click()
  await checkReaderTool('阅读设置','settings-comfort')
  const brightness=page.getByRole('slider',{name:'阅读亮度'})
  await brightness.fill('68')
  assert.equal(await brightness.inputValue(),'68')
  assert.match(await page.locator('.bk-tool-brightness output').textContent(),/68%/)
  await brightness.fill('100')
  const awake=page.getByRole('switch',{name:'阅读时保持亮屏'})
  const wasAwake=await awake.isChecked()
  await awake.setChecked(!wasAwake)
  assert.equal(await awake.isChecked(),!wasAwake)
  await awake.setChecked(wasAwake)
  await page.getByRole('button',{name:'版式与纸张',exact:true}).click()
  await page.getByRole('button',{name:'左右翻页',exact:true}).click()
  await closePanel()
  await page.getByRole('button',{name:'目录',exact:true}).click()
  const contents=await checkReaderTool('目录与导航','reader-contents')
  await contents.getByRole('heading',{name:'章节索引'}).waitFor()
  const outlineJump=contents.getByRole('button',{name:'跳转',exact:true})
  assert.equal(await outlineJump.isEnabled(),false)
  await page.getByRole('spinbutton',{name:'页码'}).fill('3')
  assert.equal(await outlineJump.isEnabled(),true)
  await page.getByRole('button',{name:'跳转',exact:true}).click()
  await page.waitForFunction(()=>{
    const viewport=document.querySelector('.bk-reading-viewport')?.getBoundingClientRect()
    const paper=document.querySelector('.bk-pdf[data-ready=true] canvas[data-presented-page="3"]')?.getBoundingClientRect()
    return viewport&&paper&&Math.abs(paper.left-viewport.left-(viewport.right-paper.right))<3&&
      Math.abs(paper.top-viewport.top-(viewport.bottom-paper.bottom))<3&&paper.height<=viewport.height
  },undefined,{timeout:8000})
  await page.getByRole('button',{name:'目录',exact:true}).click()
  await page.getByRole('spinbutton',{name:'页码'}).fill('1')
  await page.getByRole('button',{name:'跳转',exact:true}).click()
  await reflow.getByText('First PDF test page',{exact:true}).waitFor({timeout:25000})
  assert.equal(await page.locator('.bk-page-controls output').textContent(),'25%')
  await style().click()
  const sizeBefore=await reflow.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))
  const size=page.getByRole('slider',{name:/字号/})
  await size.fill('27')
  await closePanel()
  assert.equal(await reflow.evaluate(e=>getComputedStyle(e).fontSize),'27px')
  assert.notEqual(sizeBefore,27)
  assert.ok(await reflow.evaluate(e=>{
    const reader=e.closest('.bk-reader')
    const getLuminance=value=>[...value.matchAll(/\d+(?:\.\d+)?/g)].slice(0,3).map(x=>{
      const channel=Number(x[0])/255
      return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4
    }).reduce((sum,channel,i)=>sum+channel*[.2126,.7152,.0722][i],0)
    const dark=getLuminance(getComputedStyle(reader).backgroundColor)
    return document.documentElement.dataset.theme==='dark'&&dark<.06&&(getLuminance(getComputedStyle(e).color)+.05)/(dark+.05)>=7
  }))
  await page.touchscreen.tap(195,390)
  await page.locator('.bk-reader[data-chrome=false][data-immersive=true] .bk-reading-status time').waitFor()
  const fullscreenHeight=(await bookPage.boundingBox()).height
  await page.locator('.bk-reader').evaluate(e=>e.style.setProperty('--sat','42px'))
  await page.waitForFunction(()=>{
    const prose=document.querySelector('.bk-pdf-prose')
    const first=prose?.firstElementChild
    if(!first||first.textContent.trim()!=='First PDF test page')return false
    const text=document.createRange();text.selectNodeContents(first)
    const box=text.getBoundingClientRect();return box.height>0&&box.top>=42&&box.top<=79
  },null,{timeout:4000})
  await page.locator('.bk-reader').evaluate(e=>e.style.removeProperty('--sat'))
  assert.equal(await page.getByRole('button',{name:'版式',exact:true}).count(),0)
  await page.touchscreen.tap(195,390)
  await style().waitFor()
  assert.equal((await bookPage.boundingBox()).height,fullscreenHeight,'menu overlays content without resizing it')
  await page.touchscreen.tap(195,390)
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-focus.png')})
  await page.touchscreen.tap(355,390)
  await reflow.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await page.touchscreen.tap(26,390)
  await reflow.getByText('First PDF test page',{exact:true}).waitFor()
  await swipe(-165)
  await reflow.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await swipe(-165)
  await originalPdf.locator('canvas').waitFor()
  const bitmap=originalPdf.locator('canvas')
  const initialWidth=await bitmap.evaluate(c=>c.getBoundingClientRect().width)
  assert.equal(await bitmap.evaluate(c=>getComputedStyle(c).filter),'none')
  const pixel=await bitmap.evaluate(c=>Array.from(c.getContext('2d').getImageData(c.width*.25,c.height*.37,1,1).data))
  assert.deepEqual(pixel,[239,118,51,255],'original scan ink remains unchanged by night theme')
  const pinch=await bitmap.evaluate(canvas=>{
    const r=canvas.getBoundingClientRect(),v=canvas.closest('.bk-reading-viewport').getBoundingClientRect()
    const x=Math.min(v.right-98,r.left+r.width*.64),y=Math.min(v.bottom-60,r.top+r.height*.55)
    return {x,y,u:(x-r.left)/r.width,v:(y-r.top)/r.height}
  })
  await touch('touchStart',[[pinch.x-34,pinch.y],[pinch.x+34,pinch.y]])
  for(let i=1;i<=8;i++){
    await touch('touchMove',[[pinch.x+12*i/8-(34+30*i/8),pinch.y+10*i/8],[pinch.x+12*i/8+(34+30*i/8),pinch.y+10*i/8]])
    await page.waitForTimeout(20)
  }
  const preview=await bitmap.boundingBox()
  assert.ok(preview.width>initialWidth*1.5,'pinch scales the current visual before any bitmap swap')
  assert.ok(Math.hypot(preview.x+preview.width*pinch.u-pinch.x-12,preview.y+preview.height*pinch.v-pinch.y-10)<4,'the paper point follows both finger midpoint axes')
  await page.evaluate(()=>{
    let minimum=Infinity
    const read=()=>{
      const c=document.querySelector('.bk-pdf[data-ready=true] canvas')
      if(c)minimum=Math.min(minimum,c.getBoundingClientRect().width)
      window.nnZoomHandoff={minimum,frame:requestAnimationFrame(read)}
    }
    read()
  })
  await touch('touchEnd',[])
  await page.waitForFunction(w=>Number(document.querySelector('.bk-pdf[data-ready=true] canvas')?.dataset.renderedZoom)>1.5&&
    (document.querySelector('.bk-pdf[data-ready=true] canvas')?.getBoundingClientRect().width??0)>w*1.5,initialWidth)
  const landed=await bitmap.boundingBox()
  const minimum=await page.evaluate(()=>{cancelAnimationFrame(window.nnZoomHandoff.frame);return window.nnZoomHandoff.minimum})
  assert.ok(minimum>preview.width-3,'release never snaps back to the old bitmap size')
  assert.ok(Math.hypot(preview.x-landed.x,preview.y-landed.y)<4,'release holds the visually previewed document position')
  const pan=await bookPage.evaluate(e=>({x:e.scrollLeft,room:e.scrollWidth-e.clientWidth}))
  assert.ok(pan.room>100,'zoomed original has room for horizontal panning')
  await swipe(pan.x<pan.room/2?-135:135)
  await page.waitForFunction(x=>Math.abs((document.querySelector('.bk-reading-viewport')?.scrollLeft??0)-x)>32,pan.x)
  assert.equal(await page.locator('.bk-reader-page').textContent(),'3 / 4','a horizontal gesture pans, rather than turning a zoomed scan')
  await page.touchscreen.tap(195,390)
  await style().click()
  await page.getByRole('button',{name:'适应整页',exact:true}).click()
  await page.locator('.bk-appearance-panel .bk-panel-content').evaluate(e=>{e.scrollTop=0})
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-settings.png')})
  await closePanel()
  await originalPdf.waitFor()
  await swipe(-165)
  await originalPdf.getByText('Photo and electronic text',{exact:true}).waitFor()
  assert.equal(await page.locator('.bk-page-controls output').textContent(),'100%')
  await page.getByRole('button',{name:'目录',exact:true}).click()
  await page.getByRole('button',{name:/PDF outline target/}).click()
  await reflow.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await style().click()
  await page.getByRole('button',{name:'保留原版',exact:true}).click()
  await closePanel()
  await originalPdf.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await page.evaluate(()=>{
    const reader=document.querySelector('.bk-reader')
    const turn={whiteFrames:0,spinners:0,id:0}
    window.nnPdfTurn=turn
    const check=()=>{
      if(!reader.querySelector('.bk-pdf[data-ready=true] canvas'))turn.whiteFrames++
      if(reader.querySelector('.bk-loading'))turn.spinners++
      turn.id=requestAnimationFrame(check)
    }
    turn.id=requestAnimationFrame(check)
  })
  await page.getByRole('button',{name:'向后翻页',exact:true}).click()
  await originalPdf.locator('canvas[data-presented-page="3"]').waitFor()
  await page.getByRole('button',{name:'向前翻页',exact:true}).click()
  await originalPdf.locator('canvas[data-presented-page="2"]').waitFor()
  const rapid=async(name)=>{
    await page.evaluate(label=>{
      const button=document.querySelector('.bk-reader button[aria-label="'+label+'"]')
      button.click();button.click()
    },name)
  }
  await rapid('向后翻页')
  await originalPdf.locator('canvas[data-presented-page="4"]').waitFor({timeout:4000})
  await rapid('向前翻页')
  await originalPdf.locator('canvas[data-presented-page="2"]').waitFor({timeout:4000})
  assert.deepEqual(await page.evaluate(()=>{
    const turn=window.nnPdfTurn;cancelAnimationFrame(turn.id)
    return [turn.whiteFrames,turn.spinners]
  }),[0,0],'adjacent PDF page turns retain an actual bitmap without interrupting the reader')
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-pdf.png')})
  await page.touchscreen.tap(195,390)
  await page.locator('.bk-reader[data-chrome=false]').waitFor()
  await bookPage.focus()
  await page.keyboard.press('Escape')
  await page.locator('.bk-reader').waitFor({state:'detached'})
  await page.getByRole('button',{name:'阅读 版式实验',exact:true}).waitFor()
  await page.getByRole('button',{name:'阅读 版式实验',exact:true}).click()
  await originalPdf.getByText('Second PDF electronic page',{exact:true}).waitFor()
  await page.touchscreen.tap(195,390)
  await style().click()
  await page.keyboard.press('Escape')
  await page.locator('.bk-appearance-panel').waitFor({state:'detached'})
  await page.getByRole('button',{name:'退出全屏',exact:true}).click()
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  await picker.setInputFiles({name:'长卷.pdf',mimeType:'application/pdf',buffer:tinyPdf(76)})
  await page.getByRole('button',{name:'阅读 长卷',exact:true}).click()
  await style().click()
  await page.getByRole('button',{name:'连续滚动',exact:true}).click()
  await page.getByRole('button',{name:'自适应',exact:true}).click()
  await closePanel()
  await page.getByRole('button',{name:'目录',exact:true}).click()
  await page.getByRole('spinbutton',{name:'页码'}).fill('64')
  await page.getByRole('button',{name:'跳转',exact:true}).click()
  await bookPage.getByText('PDF archive folio 64',{exact:true}).waitFor()
  await page.waitForFunction(()=>document.querySelector('.bk-reader-page')?.textContent==='64 / 80'&&document.querySelector('.bk-reading-viewport')?.scrollTop>2000)
  assert.ok(Number(await stream.getAttribute('data-mounted-pdf-pages'))<=8)
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-long-jump.png')})
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  await page.getByRole('button',{name:'阅读 长卷',exact:true}).click()
  await bookPage.getByText('PDF archive folio 64',{exact:true}).waitFor()
  assert.equal(await page.locator('.bk-reader-page').textContent(),'64 / 80')
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  await page.getByRole('button',{name:'阅读 读书地图',exact:true}).click()
  await page.getByRole('heading',{name:'中文目录',exact:true}).waitFor()
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  await page.getByRole('button',{name:'阅读 山间来信',exact:true}).click()
  await page.getByText(/树、流水和有风的夜晚/).waitFor()
  await page.getByRole('button',{name:'返回书架',exact:true}).click()
  const translateButton=page.getByRole('button',{name:'沉浸式翻译',exact:true})
  const checkButton=(name)=>page.getByRole('button',{name,exact:true})
  const overlay=()=>page.locator('dialog.bk-translation-panel')
  const consent=()=>checkButton('同意并翻译')
  const sleepLocal=ms=>page.waitForTimeout(ms)
  await picker.setInputFiles({name:'译读标本.md',mimeType:'text/markdown',buffer:Buffer.from(
    '# Lantern crossing\n\nWe walked beside the silver river.\n\nSee **the tide chart** at sunrise.\n\n```js\nconst qa = "EXCLUDED-BOOK-CODE"\n```\n\n## Chapter two\n\nUNOPENED-SECOND-SECTION follows the river.\n'
  )})
  await checkButton('阅读 译读标本').click()
  await bookPage.getByText('We walked beside the silver river.',{exact:true}).waitFor()
  await translateButton.click()
  await checkButton('双语对照').click()
  await consent().waitFor()
  await sleepLocal(260)
  assert.equal(translationCalls.length,0,'opening a private book and choosing an online mode does not send anything')
  await consent().click()
  await page.locator('[data-bk-translation-line]').getByText('译 · We walked beside the silver river.',{exact:true}).waitFor()
  assert.ok(translationCalls.length>0)
  assert.ok(translationCalls.every(call=>call.q.every(text=>!text.includes('EXCLUDED-BOOK-CODE')&&!text.includes('UNOPENED-SECOND-SECTION'))))
  await bookPage.locator('p').filter({hasText:'We walked beside the silver river.'}).first().evaluate(e=>{
    const source=e.firstChild,range=document.createRange()
    range.setStart(source,3);range.setEnd(source,9)
    const selected=getSelection();selected.removeAllRanges();selected.addRange(range)
  })
  await checkButton('划线').click()
  await page.locator('mark[data-ebook-mark]').getByText('walked',{exact:true}).waitFor()
  await page.setViewportSize({width:320,height:760})
  await translateButton.click()
  assert.ok(await overlay().evaluate(el=>el.getBoundingClientRect().width<=window.innerWidth))
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-translate-mobile.png')})
  const initialRequests=translationCalls.length
  await checkButton('仅译文').click()
  await page.locator('mark[data-ebook-mark] [data-bk-translation-source]').waitFor({state:'attached'})
  await page.locator('[data-bk-translation-line="replace"]').getByText('译 · We walked beside the silver river.',{exact:true}).waitFor()
  await translateButton.click()
  await checkButton('原文').click()
  await page.locator('[data-bk-translation-line]').first().waitFor({state:'detached'})
  await page.locator('mark[data-ebook-mark]').getByText('walked',{exact:true}).waitFor()
  await translateButton.click()
  await checkButton('双语对照').click()
  assert.equal(await consent().count(),0)
  await page.locator('[data-bk-translation-line]').first().waitFor()
  await sleepLocal(300)
  assert.equal(translationCalls.length,initialRequests,'display mode changes reuse the existing translation without extra requests')
  await translateButton.click()
  await checkButton('翻译设置').click()
  await page.getByRole('heading',{name:'翻译',exact:true}).waitFor()
  await page.getByRole('button',{name:/返回/}).first().click()
  await bookPage.getByText('the tide chart',{exact:true}).waitFor()
  assert.equal(await page.locator('[data-bk-translation-line]').count(),0,'returning from settings starts in original mode')
  await translateButton.click()
  await overlay().getByRole('button',{name:/译成/}).click()
  await checkButton('FR 法语').click()
  await checkButton('双语对照').click()
  await consent().waitFor()
  assert.equal(translationCalls.length,initialRequests)
  failTranslation=true
  await consent().click()
  await sleepLocal(500)
  await translateButton.click()
  await overlay().getByText('翻译服务暂时限流，请稍后重试。',{exact:true}).waitFor()
  assert.equal(await overlay().getByText(/fixture secret/).count(),0)
  failTranslation=false
  await overlay().getByRole('button',{name:'重试',exact:true}).click()
  await overlay().getByText('译文就绪',{exact:true}).waitFor()
  assert.ok(translationCalls.some(call=>call.target==='fr'))
  await closePanel()
  await checkButton('返回书架').click()
  await checkButton('阅读 版式实验').click()
  await style().click()
  await checkButton('左右翻页').click()
  await checkButton('保留原版').click()
  await closePanel()
  await page.locator('canvas[data-presented-page="2"]').waitFor()
  await translateButton.click()
  await checkReaderTool('本页译文','reader-translation')
  await checkButton('翻译本页').click()
  await consent().click()
  await overlay().getByText('译 · Second PDF electronic page',{exact:true}).waitFor()
  assert.equal(await page.locator('canvas[data-presented-page="2"]').count(),1)
  await closePanel()
  await checkButton('向后翻页').click()
  await page.locator('canvas[data-presented-page="3"]').waitFor()
  const beforeScan=translationCalls.length
  await translateButton.click()
  await overlay().getByText('本处没有可提取的文字。',{exact:true}).waitFor()
  assert.equal(translationCalls.length,beforeScan,'an image-only PDF page is not sent to the service')
  await closePanel()
  await style().click()
  await checkButton('自适应').click()
  await closePanel()
  await checkButton('向前翻页').click()
  await bookPage.getByText('Second PDF electronic page',{exact:true}).waitFor()
  assert.equal(await translateButton.getAttribute('aria-pressed'),'true','changing PDF presentation retains session consent')
  await bookPage.locator('[data-bk-translation-line]').getByText('译 · Second PDF electronic page',{exact:true}).waitFor()
  console.log('ebook translation: mobile modes, chapter-scoped consent, safe errors & retry, saved positions and marks, PDF reflow & fixed, image-only no upload: PASS')
  await checkButton('返回书架').click()
  await checkButton('山间来信 的选项').click()
  await checkButton('更换封面样式').click()
  await page.getByRole('dialog',{name:'封面设计'}).getByRole('button',{name:'松烟',exact:true}).click()
  await checkButton('阅读 山间来信').locator('[data-cover="ink"]').waitFor()
  await page.reload({waitUntil:'domcontentloaded'});await books()
  await checkButton('阅读 山间来信').locator('[data-cover="ink"]').waitFor()
  if(await page.locator('html[data-theme=dark]').count()){
    await checkButton('切换日间主题').click()
    await page.locator('.bk-shelf[data-paper-theme=light]').waitFor()
  }
  await checkButton('切换夜间主题').click()
  await page.locator('.bk-shelf[data-paper-theme=dark]').waitFor()
  await expectAppColors(page.locator('.bk-shelf'))
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-product-dark.png')})
  await checkButton('阅读 山间来信').click()
  await page.locator('.bk-reading-prose').getByText(/树、流水/).waitFor()
  await style().click()
  await checkButton('柔和底色').click()
  await page.locator('html[data-theme=dark] .bk-reader[data-body-surface=raised]').waitFor()
  await expectAppColors(bookPage,{raised:true})
  await checkReaderTool('阅读设置','settings-main-dark')
  await checkButton('应用底色').click()
  await closePanel()
  await checkButton('返回书架').click()
  await checkButton('切换日间主题').click()
  await page.locator('.bk-shelf[data-paper-theme=light]').waitFor()
  const library=page.getByRole('navigation',{name:'书房导航',exact:true})
  await library.getByRole('button',{name:'笔记',exact:true}).click()
  await page.getByRole('heading',{name:'笔记',exact:true}).waitFor()
  const archive=page.locator('.bk-notebook')
  const q=archive.getByRole('searchbox',{name:'搜索笔记、摘录或书名',exact:true})
  await q.fill('一份保存在本机的笔记')
  assert.equal(await q.evaluate(el=>getComputedStyle(el).outlineStyle),'none','notebook search shares the same single focus surface')
  await archive.getByText('一份保存在本机的笔记',{exact:true}).waitFor()
  assert.equal(await archive.locator('.bk-note-card').count(),1)
  await archive.getByRole('button',{name:'编辑笔记',exact:true}).click()
  const noteEditor=page.getByRole('textbox',{name:'笔记',exact:true})
  const noteBorder=await noteEditor.evaluate(el=>{el.blur();return getComputedStyle(el).borderTopColor})
  await noteEditor.fill('港口手记 · 已校对')
  assert.equal(await noteEditor.evaluate(el=>getComputedStyle(el).outlineStyle),'none')
  assert.notEqual(await noteEditor.evaluate(el=>getComputedStyle(el).borderTopColor),noteBorder,'a standalone note field changes its own border on focus')
  await checkButton('保存笔记').click()
  await page.getByRole('dialog',{name:'编辑笔记',exact:true}).waitFor({state:'detached'})
  await q.fill('港口手记')
  const card=archive.locator('.bk-note-card')
  await card.getByText('港口手记 · 已校对',{exact:true}).waitFor()
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-product-notes.png')})
  await card.getByRole('button',{name:/回到原文 · 潮汐档案/}).click()
  await page.locator('.bk-reading-prose h1').getByText('潮汐尾声').waitFor()
  await style().click()
  await checkButton('应用底色').click()
  await closePanel()
  await page.locator('html[data-theme=light] .bk-reader[data-body-surface=app]').waitFor()
  await checkButton('返回书架').click()
  await card.getByText('港口手记 · 已校对',{exact:true}).waitFor()
  await card.getByRole('button',{name:'删除笔记',exact:true}).click()
  await checkButton('取消').click()
  await card.getByText('港口手记 · 已校对',{exact:true}).waitFor()
  await library.getByRole('button',{name:'阅历',exact:true}).click()
  await page.getByRole('heading',{name:'最近翻阅',exact:true}).waitFor()
  await page.locator('.bk-history').getByText('潮汐档案',{exact:true}).waitFor()
  await library.getByRole('button',{name:'书架',exact:true}).click()
  await page.getByRole('heading',{name:'书架',exact:true}).waitFor()
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-product-mobile.png')})
  await page.setViewportSize({width:1280,height:880})
  if(process.env.EBOOK_SCREENSHOTS)await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-product-desktop.png')})
  await page.setViewportSize({width:320,height:740})
  assert.equal(await page.locator('.bk-shelf').evaluate(el=>el.scrollWidth-el.clientWidth),0,'narrow shelf never overflows horizontally')
  console.log('Folio original and persistent designed jackets, global theme, searchable notes, edit, source jump, history and mobile/desktop layouts: PASS')
  const stress=join(scratch,'scan-catalog-240')
  await mkdir(stress,{recursive:true})
  for(let i=0;i<240;i++)await writeFile(join(stress,'目录索引-'+String(i).padStart(3,'0')+'.txt'),'图书扫描测试 '+i)
  await page.locator('input[webkitdirectory]').setInputFiles(stress)
  const scanDesk=page.getByRole('dialog',{name:'扫描结果',exact:true})
  await scanDesk.locator('.bk-scan-summary strong').getByText('240',{exact:true}).waitFor()
  await scanDesk.getByRole('checkbox').first().waitFor()
  const visibleSlice=await scanDesk.locator('.bk-scan-virtual-row').count()
  assert.ok(visibleSlice>0&&visibleSlice<=24,'rendered rows stay proportional to screen height, not the 240 entries')
  const searchInDesk=scanDesk.getByRole('searchbox',{name:'筛选扫描结果'})
  await searchInDesk.fill('目录索引-239')
  await scanDesk.getByRole('checkbox',{name:'目录索引-239.txt',exact:true}).waitFor()
  await scanDesk.getByRole('button',{name:/全选当前列表的 1 本/}).click()
  assert.equal(await scanDesk.getByRole('checkbox',{name:'目录索引-239.txt'}).isChecked(),true)
  await searchInDesk.fill('')
  assert.equal(await scanDesk.getByRole('button',{name:'导入 1 本图书'}).isEnabled(),true)
  assert.ok((await scanDesk.getByRole('button',{name:'导入 1 本图书'}).boundingBox()).height>=44)
  if(process.env.EBOOK_SCREENSHOTS){
    await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-scan-mobile.png')})
    await page.setViewportSize({width:1280,height:880})
    await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'folio-scan-desktop.png')})
  }
  await scanDesk.getByRole('button',{name:'返回书架'}).click()
  await scanDesk.waitFor({state:'detached'})
  assert.deepEqual(bugs,[])
  console.log('Folio scan: 240 entries, viewport-bounded rows, scoped selection and fixed mobile controls: PASS')
  console.log('one-step immersive back, safe-area geometry, tap zones, vertical and horizontal PDF, 80-page jump and resume, scan pixels, pinch, pan and reflow, Markdown, TXT: PASS')
} catch(err) {
  if(page&&process.env.EBOOK_SCREENSHOTS){
    await page.screenshot({path:join(process.env.EBOOK_SCREENSHOTS,'ebook-ui-failure.png')}).catch(()=>{})
    console.error((await page.locator('body').innerText().catch(()=>'' )).slice(0,700))
  }
  throw err
} finally {
  await browser?.close()
  if(production)await new Promise((resolve,reject)=>server.httpServer.close(err=>err?reject(err):resolve()))
  else await server.close()
}
