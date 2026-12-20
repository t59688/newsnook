import './pdfPromiseCompat.mjs'
import { AnnotationMode, GlobalWorkerOptions, OPS, PDFDataRangeTransport, PasswordResponses, TextLayer, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createAndroidPdfRaster, hasPdfInk } from './androidPdfRaster'
import { createPdfRenderQueue, pdfTaskDeadline } from './pdfRenderQueue'
import { bookPositionLabel } from '../model'
import { createPdfSurfaceCache } from './pdfSurfaceCache'
import { analyzePdfText, pdfTranslationBlocks, type PdfReadingPage } from './pdfReadingText'
import workerUrl from 'virtual:newsnook-pdf-worker'
import type { BookSession, ContentsEntry, PdfRenderViewport, RequestPdfPassword } from './contracts'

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


const documentOptions={
  useWorkerFetch:false,BinaryDataFactory:LocalPdfBinaryData,enableXfa:false,
  isOffscreenCanvasSupported:false,maxImageSize:36_000_000,
  // Older Android WebViews may block on CJK font registration or GPU canvas copies.
  disableFontFace:legacyAndroidCanvas,useWasm:!legacyAndroidCanvas,
}

class ShelfPdfRange extends PDFDataRangeTransport {
  private stopped=false
  private readonly blob:Blob
  constructor(blob:Blob){super(blob.size,null);this.blob=blob}
  override requestDataRange(begin:number,end:number){
    void this.blob.slice(begin,end).arrayBuffer().then(chunk=>{
      if(!this.stopped)this.onDataRange(begin,new Uint8Array(chunk))
    }).catch(()=>{/* The bounded document task handles an unreadable range. */})
  }
  override abort(){this.stopped=true}
}

function coverHasContent(canvas:HTMLCanvasElement){
  if(canvas.width<24||canvas.height<24)return false
  const pixels=canvas.getContext('2d')?.getImageData(0,0,canvas.width,canvas.height).data
  if(!pixels)return false
  // Reject blank paper, not text-only or vector-only title pages.
  let ink=0
  for(let i=0;i<pixels.length;i+=16)if(pixels[i+3]>15&&Math.min(pixels[i],pixels[i+1],pixels[i+2])<236&&++ink>=12)return true
  return false
}

/** Read only the first usable page; do not create an interactive reader or load its outline. */
export async function renderPdfShelfCover(blob:Blob, signal:AbortSignal):Promise<Blob|undefined>{
  const task=getDocument({...documentOptions,range:new ShelfPdfRange(blob),disableAutoFetch:true,disableStream:true})
  let initialized=false
  const settled=task.promise.then(()=>{initialized=true},()=>{initialized=true})
  const destroy=()=>{void task.destroy().catch(()=>{})}
  const native=createAndroidPdfRaster(blob)
  const canvas=document.createElement('canvas')
  try{
    const pdf=await pdfTaskDeadline(task.promise,5000,signal)
    for(let index=0;index<Math.min(pdf.numPages,3);index++){
      const page=await pdfTaskDeadline(pdf.getPage(index+1),3500,signal)
      const base=page.getViewport({scale:1})
      const viewport=page.getViewport({scale:Math.min(256/base.width,358/base.height)})
      const width=Math.max(1,Math.round(viewport.width)),height=Math.max(1,Math.round(viewport.height))
      const paintNative=()=>native.paint(index,width,height,canvas,signal)
      const tryNativeFirst=legacyAndroidCanvas&&native.enabled&&blob.size<=16*1024*1024
      let nativePainted=false
      if(tryNativeFirst)try{await paintNative();nativePainted=true}catch{signal.throwIfAborted()}
      if(!nativePainted){
        canvas.width=width;canvas.height=height
        const context=canvas.getContext('2d',{willReadFrequently:true})
        if(!context)throw new Error('无法创建封面绘制缓冲。')
        const render=page.render({canvas,canvasContext:context,viewport,annotationMode:AnnotationMode.DISABLE})
        try{await pdfTaskDeadline(render.promise,3000,signal)}
        catch(error){render.cancel();signal.throwIfAborted();if(!native.enabled)throw error}
        if(native.enabled&&!coverHasContent(canvas)){
          // A completed but white old-WebView frame isn't necessarily a blank source page.
          try{await paintNative()}catch{signal.throwIfAborted()}
        }
      }
      if(coverHasContent(canvas))return await new Promise<Blob|undefined>(resolve=>
        canvas.toBlob(result=>resolve(result??undefined),'image/webp',.85))
    }
  }finally{
    if(initialized)destroy()
    else{
      // pdf.js 6 can throw inside the worker if Terminate cuts off its Ready handshake.
      // This stops our painting immediately and releases its initialization when it settles.
      const timer=setTimeout(destroy,8000)
      void settled.then(()=>{clearTimeout(timer);if(!task.destroyed)destroy()})
    }
    native.dispose();canvas.width=canvas.height=0
  }
}

export async function openPdf(blob:Blob, askPassword?:RequestPdfPassword):Promise<BookSession>{
  const task=getDocument({...documentOptions,data:new Uint8Array(await blob.arrayBuffer())})
  let passwordProtected=false
  if(askPassword)task.onPassword=(update:(password:string)=>void,reason:number)=>{
    passwordProtected=true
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
    // Navigation addresses physical pages. The document may restart or repeat its printed labels.
    const title=(index:number)=>bookPositionLabel('pdf',index)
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
    type PdfPage=Awaited<ReturnType<typeof pdf.getPage>>
    type Frame={
      page:PdfPage;viewport:ReturnType<PdfPage['getViewport']>;renderer:'pdfjs'|'android-pdfium';
      surface:{kind:'pixels';value:ImageData}|{kind:'canvas';value:HTMLCanvasElement};
    }
    const surfaceCache=createPdfSurfaceCache<Frame>(20*1024*1024,3)
    const inflight=new Map<string,{signal:AbortSignal;promise:Promise<Frame>}>()
    const lifetime=new AbortController()
    let warming=false
    const key=({index,width,height,zoom,pixelBudget}:PdfRenderViewport)=>[index,width,height??0,zoom,pixelBudget??6_000_000].join(':')
    const useNative=androidRaster.enabled&&legacyAndroidCanvas&&!passwordProtected

    function frameFor(args:PdfRenderViewport,signal:AbortSignal){
      const id=key(args)
      const cached=surfaceCache.get(id)
      if(cached)return Promise.resolve(cached)
      const current=inflight.get(id)
      if(current&&!current.signal.aborted)return pdfTaskDeadline(current.promise,15_000,signal)
      const promise=renderQueue(async():Promise<Frame>=>{
        const page=await pdfTaskDeadline(pdf.getPage(args.index+1),6500,signal)
        signal.throwIfAborted()
        const base=page.getViewport({scale:1})
        const fit=Math.min(Math.max(120,args.width)/base.width,args.height?Math.max(120,args.height)/base.height:Infinity)
        const viewport=page.getViewport({scale:fit*args.zoom})
        const ratio=Math.min(window.devicePixelRatio||1,2.1,Math.sqrt((args.pixelBudget??6_000_000)/(viewport.width*viewport.height)),4096/Math.max(viewport.width,viewport.height))
        const staging=document.createElement('canvas')
        staging.width=Math.max(1,Math.floor(viewport.width*ratio))
        staging.height=Math.max(1,Math.floor(viewport.height*ratio))
        let retainedCanvas=false
        try{
          let renderer:Frame['renderer']='pdfjs',nativeError:unknown
          if(useNative){
            // On affected WebViews the platform renderer is the primary path.
            // Do not intentionally wait for a known-broken PDF.js raster on every page.
            try{
              await androidRaster.paint(args.index,staging.width,staging.height,staging,signal)
              renderer='android-pdfium'
            }catch(error){signal.throwIfAborted();nativeError=error}
          }
          if(renderer==='pdfjs'){
            if(legacyAndroidCanvas)staging.getContext('2d',{willReadFrequently:true})
            const task=page.render({canvas:staging,viewport,annotationMode:AnnotationMode.ENABLE,transform:[ratio,0,0,ratio,0,0]})
            try{await pdfTaskDeadline(task.promise,10_000,signal)}
            catch(error){task.cancel();throw error}
          }
          signal.throwIfAborted()
          let surface:Frame['surface']
          if(legacyAndroidCanvas){
            const context=staging.getContext('2d',{willReadFrequently:true})
            if(!context)throw new Error('无法创建本页的绘制缓冲。')
            const pixels=context.getImageData(0,0,staging.width,staging.height)
            if(nativeError&&!hasPdfInk(pixels.data)){
              const facts=await pdfReadingPage(args.index)
              if(facts.mode!=='original'||facts.reason!=='blank')throw nativeError
            }
            surface={kind:'pixels',value:pixels}
          }else{surface={kind:'canvas',value:staging};retainedCanvas=true}
          const frame={page,viewport,renderer,surface}
          if(!lifetime.signal.aborted)surfaceCache.put(id,frame,staging.width*staging.height*4)
          return frame
        }finally{if(!retainedCanvas)staging.width=staging.height=0}
      },signal)
      const job={signal,promise}
      inflight.set(id,job)
      const forget=()=>{if(inflight.get(id)===job)inflight.delete(id)}
      void promise.then(forget,forget)
      return promise
    }

    return {
      pdfReadingPage,count:pdf.numPages,toc,title,
      async pdfTranslationText(index){
        const content=await pdfTaskDeadline(pdf.getPage(index+1).then(page=>page.getTextContent()),7000)
        return pdfTranslationBlocks(content.items.filter(item=>'str' in item))
      },
      async chapter(){return {html:''}},
      async text(index){
        const page=await pdf.getPage(index+1)
        const content=await page.getTextContent()
        return content.items.map(item=>'str' in item?item.str:'').join('')
      },
      warmPdf(args){
        // At most one speculative raster can occupy the two-slot foreground queue.
        if(warming||args.index<0||args.index>=pdf.numPages||lifetime.signal.aborted||
          surfaceCache.get(key(args))||inflight.has(key(args)))return
        warming=true
        void frameFor(args,lifetime.signal).catch(()=>{}).finally(()=>{warming=false})
      },
      async renderPdf({canvas,layer,signal,onTextReady,...args}){
        const {surface,renderer,page,viewport}=await frameFor(args,signal)
        signal.throwIfAborted()
        const context=canvas.getContext('2d',legacyAndroidCanvas?{willReadFrequently:true}:undefined)
        if(!context)throw new Error('无法创建本页的绘制缓冲。')
        canvas.width=surface.value.width;canvas.height=surface.value.height
        if(surface.kind==='pixels')context.putImageData(surface.value,0,0)
        else context.drawImage(surface.value,0,0)
        const pane=canvas.parentElement
        if(pane){
          pane.style.setProperty('--bk-pdf-base-width',viewport.width/args.zoom+'px')
          pane.style.setProperty('--bk-pdf-base-height',viewport.height/args.zoom+'px')
          pane.style.setProperty('--bk-pdf-base-scale',String(viewport.scale/args.zoom))
          pane.dataset.geometry='true'
        }
        canvas.dataset.renderedZoom=String(args.zoom)
        canvas.dataset.renderer=renderer
        canvas.dataset.presentedPage=String(args.index+1)

        // Publish the new bitmap before rebuilding selectable text. Warmed neighbours
        // never allocate hidden text layers or advance the reader's page indicator.
        layerJobs.get(layer)?.abort()
        const job=new AbortController()
        layerJobs.set(layer,job)
        layer.replaceChildren();layer.dataset.pdfTextReady='pending'
        const timer=setTimeout(()=>{
          if(signal.aborted||job.signal.aborted)return
          const detached=document.createElement('div')
          const text=new TextLayer({container:detached,textContentSource:page.streamTextContent(),viewport})
          const cancel=()=>text.cancel()
          job.signal.addEventListener('abort',cancel,{once:true})
          void pdfTaskDeadline(text.render(),7000,job.signal).then(()=>{
            if(signal.aborted||job.signal.aborted)return
            layer.replaceChildren(...detached.childNodes)
            const rotation=detached.getAttribute('data-main-rotation')
            if(rotation!==null)layer.setAttribute('data-main-rotation',rotation)
            else layer.removeAttribute('data-main-rotation')
            for(const name of ['width','height'])layer.style.setProperty(name,detached.style.getPropertyValue(name))
            layer.dataset.pdfTextReady='ready';onTextReady?.()
          }).catch(()=>{
            cancel()
            if(!signal.aborted&&!job.signal.aborted){layer.dataset.pdfTextReady='unavailable';onTextReady?.()}
          }).finally(()=>{
            signal.removeEventListener('abort',abort)
            job.signal.removeEventListener('abort',cancel)
          })
        },0)
        const abort=()=>{clearTimeout(timer);job.abort()}
        signal.addEventListener('abort',abort,{once:true})
      },
      dispose:()=>{lifetime.abort();surfaceCache.clear();inflight.clear();androidRaster.dispose();void task.destroy().catch(()=>{})},
    }
  } catch(err){void task.destroy().catch(()=>{});throw err}
}
