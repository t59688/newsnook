// Offline product review: actual React workspace + compiled app theme; no native plugin or network.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const baseline=process.argv.includes('--baseline')
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright'
import {build} from 'esbuild'
const dir=process.env.BROWSER_TEST_EVIDENCE_DIR || path.join(tmpdir(),'newsnook-browser-chrome')
await mkdir(dir,{recursive:true})
const out=await build({entryPoints:['scripts/browser-dialog-focus.fixture.tsx'],plugins:baseline?[{name:'baseline-chrome',setup(b){b.onLoad({filter:/Browser(StartPage|Workspace|AddressBar)\.tsx$/},({path:p})=>({contents:execFileSync('git',['show','HEAD:'+path.relative(process.cwd(),p).replaceAll('\\','/')],{encoding:'utf8'}),loader:'tsx'}))}}]:[],bundle:true,write:false,outdir:'out',format:'esm',platform:'browser',jsx:'automatic',define:{'import.meta.env.DEV':'false','import.meta.env.PROD':'true','import.meta.env.MODE':'"test"','process.env.NODE_ENV':'"production"'},loader:{'.svg':'dataurl','.woff2':'dataurl'}})
const js=out.outputFiles.find(f=>f.path.endsWith('.js')).text
const css=out.outputFiles.find(f=>f.path.endsWith('.css'))?.text||''
const assets=await readdir('dist/assets')
const chromeCss=baseline?execFileSync('git',['show','HEAD:src/features/browser/browser.css'],{encoding:'utf8'}):await readFile('src/features/browser/browser.css','utf8')
const theme=await readFile('dist/assets/'+assets.find(f=>/^index-.*\.css$/.test(f)),'utf8')
const logo=await readFile('public/favicon.svg')
const browser=await chromium.launch({channel:'msedge',args:['--disable-gpu']})
try {
 const matrix=[]
 for(const [width,height,mode] of [[360,800,'light'],[393,852,'dark'],[1100,800,'light']]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<600,reducedMotion:'reduce'})
  await page.route('**/*',route=>{
   const u=new URL(route.request().url())
   if(u.origin!=='http://fixture.test')return route.abort()
   if(u.pathname==='/app.js')return route.fulfill({contentType:'application/javascript',body:js})
   if(u.pathname==='/theme.css')return route.fulfill({contentType:'text/css',body:theme+'\n'+css+'\n'+chromeCss})
   if(u.pathname==='/favicon.svg')return route.fulfill({contentType:'image/svg+xml',body:logo})
   if(u.pathname!=='/')return route.abort()
   return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html data-scheme="buer" data-theme="'+mode+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/theme.css"><div id="root"></div><script type="module" src="/app.js"></script></html>'})
  })
  page.on('pageerror',err=>console.error(err.message))
  await page.goto('http://fixture.test/?case=theme-home&theme='+mode)
  await page.locator('.browser-start-search').waitFor({timeout:10000})
  await page.screenshot({path:path.join(dir,'home-'+width+'.png')})
  const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,toolbar:document.querySelector('.browser-toolbar').getBoundingClientRect().height,address:document.querySelector('.browser-address').getBoundingClientRect().width,navTargets:[...document.querySelectorAll('.browser-toolbar .browser-icon-button')].map(b=>b.getBoundingClientRect()).filter(r=>r.width).map(r=>[r.width,r.height])}))
  assert.ok(metrics.scroll<=width && metrics.address>=70)
  assert.ok(metrics.navTargets.every(([w,h])=>w>=44 && h>=44))
  await page.locator('.browser-start-search').click()
  await page.locator('.browser-search-content').waitFor({timeout:3000})
  await page.screenshot({path:path.join(dir,'search-'+width+'.png')})
  await page.getByRole('button',{name:'取消',exact:true}).click()
  await page.getByRole('button',{name:'标签页',exact:true}).click()
  await page.locator('.browser-tab-grid').waitFor()
  assert.equal(await page.getByRole('button',{name:'返回主页'}).getAttribute('aria-current'),'page')
  await page.screenshot({path:path.join(dir,'tabs-'+width+'.png')})
  await page.getByRole('button',{name:'返回主页'}).click()
  await page.locator('.browser-start-search').waitFor()
  const inset = width<600 ? 32 : 0
  await page.evaluate(px => document.documentElement.style.setProperty('--sat-native',px+'px'),inset)
  await page.waitForFunction(px => document.querySelector('[data-browser-viewport]')?.getBoundingClientRect().top===px,inset)
  const top=await page.locator('[data-browser-viewport]').evaluate(el=>el.getBoundingClientRect().top)
  const toolbar=await page.locator('.browser-toolbar').evaluate(el=>el.getBoundingClientRect().top)
  assert.equal(top,inset,'first interactive surface must clear the native inset exactly once')
  await page.locator('.browser-start-search').click()
  assert.equal(await page.locator('.browser-search-form').evaluate(el=>el.getBoundingClientRect().top),inset)
  matrix.push({...metrics,inset,viewportTop:top,toolbarTop:toolbar})
  await page.goto('http://fixture.test/?case=theme-private-home&theme='+mode)
  await page.locator('.browser-workspace[data-private-mode="true"] .browser-start-search').waitFor()
  assert.equal(await page.getByRole('heading',{name:'隐私浏览',exact:true}).count(),1)
  await page.screenshot({path:path.join(dir,'private-'+width+'.png')})
  await page.close()
 }
 await writeFile(path.join(dir,'metrics.json'),JSON.stringify(matrix,null,2))
 console.log(JSON.stringify(matrix))
} finally {await browser.close()}
