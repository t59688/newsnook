import './pdfPromiseCompat.mjs'
import { AnnotationMode, GlobalWorkerOptions, OPS, PasswordResponses, TextLayer, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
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
    const outline=await pdf.getOutline().catch(()=>null)
    async function follow(items:NonNullable<typeof outline>, level:number):Promise<void>{
      if(level>8)return
      for(const item of items){
        if(toc.length>=1400)return
        if(item.dest){
          try{
            const dest=typeof item.dest==='string'?await pdf.getDestination(item.dest):item.dest
            const page=dest?.[0]
            const idx=typeof page==='number'?page:page?await pdf.getPageIndex(page):undefined
            if(idx!==undefined&&idx>=0&&idx<pdf.numPages)toc.push({section:idx,title:item.title,level})
          }catch{/* skip a broken or external outline reference */}
        }
        await follow(item.items,level+1)
      }
    }
    if(outline)await follow(outline,0)
    const labels=await pdf.getPageLabels().catch(()=>null)
    const title=(index:number)=>'第 '+(labels?.[index] ?? index+1)+' 页'
    const reflowCache=new Map<number,Promise<PdfReadingPage>>()
    function pdfReadingPage(index:number){
      const cached=reflowCache.get(index)
      if(cached)return cached
      const pending=(async():Promise<PdfReadingPage>=>{
        const page=await pdf.getPage(index+1)
        const content=await page.getTextContent()
        const items=content.items.filter(item=>'str' in item)
        if(!items.some(item=>item.str.trim()))return {mode:'original',reason:'scan'}
        const [list,annotations]=await Promise.all([
          page.getOperatorList({annotationMode:AnnotationMode.DISABLE}),page.getAnnotations({intent:'display'}),
        ])
        const keepOriginal=page.rotate%360!==0 || annotations.length>0 || list.fnArray.some((op,i)=>
          !simpleOperators.has(op) || (op===OPS.setTextRenderingMode && list.argsArray[i]?.[0]!==0))
        return analyzePdfText(items,keepOriginal)
      })().catch(():PdfReadingPage=>({mode:'original',reason:'layout'}))
      if(reflowCache.size>=24)reflowCache.delete(reflowCache.keys().next().value!)
      reflowCache.set(index,pending)
      return pending
    }
    return {
      pdfReadingPage,count:pdf.numPages,toc,title,
      async chapter(){return {html:''}},
      async text(index){
        const page=await pdf.getPage(index+1)
        const content=await page.getTextContent()
        return content.items.map(item=>'str' in item?item.str:'').join('')
      },
      async renderPdf({index,canvas,layer,width,height,zoom,pixelBudget,signal}){
        const page=await pdf.getPage(index+1)
        if(signal.aborted)return
        const base=page.getViewport({scale:1})
        const fit=Math.min(Math.max(120,width)/base.width,height?Math.max(120,height)/base.height:Infinity)
        const viewport=page.getViewport({scale:fit*zoom})
        const maxPixels=pixelBudget??12_000_000
        const ratio=Math.min(window.devicePixelRatio||1,2.4,Math.sqrt(maxPixels/(viewport.width*viewport.height)),4096/Math.max(viewport.width,viewport.height))
        canvas.width=Math.max(1,Math.floor(viewport.width*ratio));canvas.height=Math.max(1,Math.floor(viewport.height*ratio))
        canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px'
        layer.style.setProperty('--scale-factor',String(viewport.scale))
        layer.style.setProperty('--total-scale-factor',String(viewport.scale))
        layer.replaceChildren()
        const render=page.render({canvas,viewport,annotationMode:AnnotationMode.ENABLE,transform:[ratio,0,0,ratio,0,0]})
        const text=new TextLayer({container:layer,textContentSource:page.streamTextContent(),viewport})
        const cancel=()=>{render.cancel();text.cancel()}
        signal.addEventListener('abort',cancel,{once:true})
        try{await Promise.all([render.promise,text.render()])}
        finally{signal.removeEventListener('abort',cancel)}
      },
      dispose:()=>{void task.destroy().catch(()=>{})},
    }
  } catch(err){void task.destroy().catch(()=>{});throw err}
}
