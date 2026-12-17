import './pdfPromiseCompat.mjs'
import { AnnotationMode, GlobalWorkerOptions, OPS, PasswordResponses, TextLayer, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createAndroidPdfRaster, hasPdfInk } from './androidPdfRaster'
import { createPdfRenderQueue, pdfTaskDeadline } from './pdfRenderQueue'
import { analyzePdfText, type PdfReadingPage } from './pdfReadingText'
import workerUrl from 'virtual:newsnook-pdf-worker'
import type { BookSession, ContentsEntry, RequestPdfPassword } from './contracts'

const packageFiles=import.meta.glob<string>('/node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm}/*.{bcmap,pfb,ttf,wasm}',{
  eager:true,query:'?url&no-inline',import:'default',
})
const urls=new Map(Object.entries(packageFiles).map(([path,url])=>[path.split('/').slice(-2).join('/'),url]))
const kinds: Record<string,string>={cMapUrl:'cmaps',standardFontDataUrl:'standard_fonts',wasmUrl:'wasm'}
class LocalPdfBinaryData {
  async fetch({kind,filename}:{kind:string;filename:string}) {
    const asset=urls.get(String(kinds[kind])+'/'+filename)
    if(!asset)throw new Error('PDF 资源不可用。')
    const response=await fetch(asset)
    if(!response.ok)throw new Error('PDF 资源无法读取。')
    return new Uint8Array(await response.arrayBuffer())
  }
}
GlobalWorkerOptions.workerSrc=workerUrl

const chromiumMajor=Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]??'0')
const legacyAndroidCanvas=/Android/i.test(navigator.userAgent)&&chromiumMajor>0&&chromiumMajor<120

const simpleOperators = new Set<number>([
  OPS.dependency, OPS.save, OPS.restore, OPS.transform,
  OPS.beginText, OPS.endText, OPS.setCharSpacing, OPS.setWordSpacing, OPS.setHScale,
  OPS.setLeading, OPS.setFont, OPS.setTextRenderingMode, OPS.setTextRise,
  OPS.moveText, OPS.setLeadingMoveText, OPS.setTextMatrix, OPS.nextLine, OPS.showText,
  OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText,
  OPS.setFillGray, OPS.setFillRGBColor, OPS.setFillCMYKColor, OPS.markPoint,
  OPS.markPointProps, OPS.beginMarkedContent, OPS.beginMarkedContentProps, OPS.endMarkedContent,
])

export async function openPdf(blob:Blob, askPassword?:RequestPdfPassword):Promise<BookSession>{
  const task=getDocument({
    data:new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch:false,BinaryDataFactory:LocalPdfBinaryData,enableXfa:false,
    isOffscreenCanvasSupported:false, maxImageSize:36_000_000,
    // Older Android WebViews may block on CJK font registration or GPU canvas copies.
    disableFontFace:legacyAndroidCanvas, useWasm:!legacyAndroidCanvas,
  })
  if(askPassword)task.onPassword=(update:(password:string)=>void,reason:number)=>{
    void askPassword(reason===PasswordResponses.INCORRECT_PASSWORD).then(password=>{
      if(password===undefined){void task.destroy().catch(()=>{});return}
      update(password)
    }).catch(()=>{void task.destroy().catch(()=>{})})
  }
  try{
    const pdf=await task.promise
    if(!pdf.numPages)throw new Error('PDF 中未找到可阅读页面。')
    const toc:ContentsEntry[]=[]
    const outline=await pdfTaskDeadline(pdf.getOutline(),1600).catch(()=>null)
    async function follow(items:NonNullable<typeof outline>, level:number):Promise<void>{
      if(level>8)return
      for(const item of items){
        if(toc.length>=1400)return
        if(item.dest){
          try{
            const dest=typeof item.dest==='string'?await pdfTaskDeadline(pdf.getDestination(item.dest),900):item.dest
            const page=dest?.[0]
            const idx=typeof page==='number'?page:page?await pdf.getPageIndex(page):undefined
            if(idx!==undefined&&idx>=0&&idx<pdf.numPages)toc.push({section:idx,title:item.title,level})
          }catch{/* skip a broken or external outline reference */}
        }
        await follow(item.items,level+1)
      }
    }
    if(outline)await follow(outline,0)
    const labels=await pdfTaskDeadline(pdf.getPageLabels(),1200).catch(()=>null)
    const title=(index:number)=>'第 '+(labels?.[index] ?? index+1)+' 页'
    const reflowCache=new Map<number,Promise<PdfReadingPage>>()
    const renderQueue=createPdfRenderQueue(2)
    const androidRaster=createAndroidPdfRaster(blob)
    const layerJobs=new WeakMap<HTMLDivElement,AbortController>()
    function pdfReadingPage(index:number){
      const cached=reflowCache.get(index)
      if(cached)return cached
      const pending=(async():Promise<PdfReadingPage>=>{
        const page=await pdf.getPage(index+1)
        const content=await page.getTextContent()
        const items=content.items.filter(item=>'str' in item)
        const [list,annotations]=await Promise.all([
          page.getOperatorList({annotationMode:AnnotationMode.DISABLE}),page.getAnnotations({intent:'display'}),
        ])
        if(!items.some(item=>item.str.trim()))return {mode:'original',reason:!list.fnArray.length&&!annotations.length?'blank':'scan'}
        const keepOriginal=page.rotate%360!==0 || annotations.length>0 || list.fnArray.some((op,i)=>
          !simpleOperators.has(op) || (op===OPS.setTextRenderingMode && list.argsArray[i]?.[0]!==0))
        return analyzePdfText(items,keepOriginal)
      })()
      const decided=pdfTaskDeadline(pending,1800).catch(():PdfReadingPage=>({mode:'original',reason:'layout'}))
      if(reflowCache.size>=24)reflowCache.delete(reflowCache.keys().next().value!)
      reflowCache.set(index,decided)
      return decided
    }
    return {
      pdfReadingPage,count:pdf.numPages,toc,title,
      async chapter(){return {html:''}},
      async text(index){
        const page=await pdf.getPage(index+1)
        const content=await page.getTextContent()
        return content.items.map(item=>'str' in item?item.str:'').join('')
      },
      async renderPdf({index,canvas,layer,width,height,zoom,pixelBudget,signal,onTextReady}){
        await renderQueue(async()=>{
          const page=await pdfTaskDeadline(pdf.getPage(index+1),6500,signal)
          if(signal.aborted)return
          const base=page.getViewport({scale:1})
          const fit=Math.min(Math.max(120,width)/base.width,height?Math.max(120,height)/base.height:Infinity)
          const viewport=page.getViewport({scale:fit*zoom})
          const maxPixels=pixelBudget??6_000_000
          const ratio=Math.min(window.devicePixelRatio||1,2.1,Math.sqrt(maxPixels/(viewport.width*viewport.height)),4096/Math.max(viewport.width,viewport.height))
          // Stage off-DOM. An aborted or superseded render must never clear the last usable frame.
          const staging=document.createElement('canvas')
          staging.width=Math.max(1,Math.floor(viewport.width*ratio));staging.height=Math.max(1,Math.floor(viewport.height*ratio))
          const software=legacyAndroidCanvas?staging.getContext('2d',{willReadFrequently:true}):null
          const render=page.render({canvas:staging,viewport,annotationMode:AnnotationMode.ENABLE,transform:[ratio,0,0,ratio,0,0]})
          let succeeded=false
          let pdfJsError:unknown
          try{
            await pdfTaskDeadline(render.promise,androidRaster.enabled&&legacyAndroidCanvas?5200:12500,signal)
            if(signal.aborted)return
            succeeded=true
          }catch(err){pdfJsError=err}
          finally{if(!succeeded)render.cancel()}
          try{
            if(signal.aborted)return
            const pixels=succeeded&&software?software.getImageData(0,0,staging.width,staging.height):undefined
            const unexpectedlyWhite=Boolean(pixels&&!hasPdfInk(pixels.data))
            let nativePainted=false
            if(androidRaster.enabled&&legacyAndroidCanvas&&(!succeeded||unexpectedlyWhite)){
              const facts=await pdfReadingPage(index)
              if(signal.aborted)return
              if(facts.mode!=='original'||facts.reason!=='blank'){
                try{
                  await androidRaster.paint(index,staging.width,staging.height,canvas,signal)
                  nativePainted=true
                }catch(err){
                  if(!succeeded||unexpectedlyWhite)throw err
                }
              }
            }
            if(!nativePainted){
              if(!succeeded)throw pdfJsError??new Error('本页无法绘制。')
              const context=canvas.getContext('2d')
              if(!context)throw new Error('无法创建本页的绘制缓冲。')
              canvas.width=staging.width;canvas.height=staging.height
              if(pixels)context.putImageData(pixels,0,0)
              else context.drawImage(staging,0,0)
            }
            canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px'
            canvas.dataset.renderer=nativePainted?'android-pdfium':'pdfjs'
          }finally{
            staging.width=staging.height=0
          }
          if(signal.aborted)return
          // Searchable text is a best-effort overlay; it must not hold the raster hostage.
          layerJobs.get(layer)?.abort()
          const job=new AbortController()
          layerJobs.set(layer,job)
          const detached=document.createElement('div')
          layer.style.setProperty('--scale-factor',String(viewport.scale))
          layer.style.setProperty('--total-scale-factor',String(viewport.scale))
          layer.replaceChildren()
          const text=new TextLayer({container:detached,textContentSource:page.streamTextContent(),viewport})
          const abort=()=>{job.abort();text.cancel()}
          signal.addEventListener('abort',abort,{once:true})
          void pdfTaskDeadline(text.render(),7000,job.signal).then(()=>{
            if(signal.aborted||job.signal.aborted)return
            layer.replaceChildren(...detached.childNodes)
            const rotation=detached.getAttribute('data-main-rotation')
            if(rotation!==null)layer.setAttribute('data-main-rotation',rotation)
            else layer.removeAttribute('data-main-rotation')
            for(const key of ['width','height'])layer.style.setProperty(key,detached.style.getPropertyValue(key))
            onTextReady?.()
          }).catch(()=>text.cancel()).finally(()=>signal.removeEventListener('abort',abort))
        },signal)
      },
      dispose:()=>{androidRaster.dispose();void task.destroy().catch(()=>{})},
    }
  } catch(err){void task.destroy().catch(()=>{});throw err}
}
