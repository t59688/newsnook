import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { RefreshCw } from 'lucide-react'
import { drawBookHighlights } from './annotationDom'
import type { BookSession } from './formats/contracts'
import type { PdfReadingPage } from './formats/pdfReadingText'
import type { Annotation, ChineseVariantMode, ReadingPlace, ReaderPreference } from './model'
import { StreamProse } from './StreamProse'
import { BookProse } from './BookProse'
import { FolioPagePending } from './FolioLoading'
import type { BookTranslationView } from './useBookTranslation'
import type { PdfZoomAnchor } from './pdfZoomGeometry'
import { alignPdfZoom } from './pdfViewportZoom'
import { useStreamWindow, type StreamJump } from './useStreamWindow'

export type PdfJump=StreamJump
type Match={section:number;start:number;end:number}
type PageProps={
  translation:BookTranslationView;index:number;top:number;estimate:number;width:number;height:number;zoom:number;fitPage:boolean;
  mode:ReaderPreference['pdfMode'];session:BookSession;marks:Annotation[];hit:Match|null;
  measure:(index:number,height:number)=>void;onRendered:(index:number)=>void;
  allowRaster:boolean;focusRequest:PdfZoomAnchor|null;onRasterSettled:(index:number)=>void;
  cue:boolean;onPresented?: (index:number)=>void;chineseVariant?:ChineseVariantMode;
}
const PdfStreamPage=memo(function PdfStreamPage({translation,index,top,estimate,width,height,zoom,fitPage,mode,session,marks,hit,measure,onRendered,allowRaster,focusRequest,onRasterSettled,cue,onPresented,chineseVariant='none'}:PageProps){
  const row=useRef<HTMLElement>(null),canvas=useRef<HTMLCanvasElement>(null),layer=useRef<HTMLDivElement>(null),words=useRef<HTMLDivElement>(null)
  const [analysis,setAnalysis]=useState<PdfReadingPage|null>(null),[ready,setReady]=useState(false)
  const [failure,setFailure]=useState(false),[retry,setRetry]=useState(0),[textVersion,setTextVersion]=useState(0)
  const wantsText=mode==='auto'&&analysis?.mode==='text'
  const wantsRaster=mode==='original'||analysis?.mode==='original'
  const showsText=analysis?.mode==='text'&&(wantsText||!ready)
  const loaded=showsText||ready||failure
  useEffect(()=>{
    if(mode==='original'||!session.pdfReadingPage)return
    let current=true
    void session.pdfReadingPage(index).then(
      result=>{if(current)setAnalysis(result)},
      ()=>{if(current)setAnalysis({mode:'original',reason:'layout'})},
    )
    return ()=>{current=false}
  },[session,index,mode])
  useLayoutEffect(()=>{
    if(loaded)onPresented?.(index)
  },[index,loaded,onPresented])
  useEffect(()=>{
    if(!allowRaster||!wantsRaster||!session.renderPdf||!canvas.current||!layer.current||width<100)return
    const controller=new AbortController()
    setFailure(false)
    void session.renderPdf({index,canvas:canvas.current,layer:layer.current,width:width-18,
      height:fitPage?height-25:undefined,zoom,pixelBudget:2_200_000,signal:controller.signal,
      onTextReady:()=>{if(!controller.signal.aborted)setTextVersion(v=>v+1)}}).then(()=>{
      if(!controller.signal.aborted){setReady(true);onRasterSettled(index)}
    }).catch(()=>{if(!controller.signal.aborted){setFailure(true);onRasterSettled(index)}})
    return ()=>controller.abort()
  },[allowRaster,focusRequest,onRasterSettled,wantsRaster,session,index,width,height,zoom,fitPage,retry])
  useLayoutEffect(()=>{
    const node=row.current
    if(!node||!loaded)return
    const size=()=>measure(index,node.getBoundingClientRect().height)
    size()
    const observer=new ResizeObserver(size)
    observer.observe(node)
    return ()=>observer.disconnect()
  },[loaded,measure,index])
  useLayoutEffect(()=>{
    const target=showsText?words.current:layer.current
    if(!loaded||!target)return
    drawBookHighlights(target,[...(hit?.section===index?[{from:hit.start,to:hit.end,color:'search'}]:[]),...marks.filter(m=>m.place.section===index&&m.kind!=='bookmark')])
    onRendered(index)
  },[hit,index,loaded,marks,onRendered,showsText,textVersion])

  return <article ref={row} className="bk-stream-page" data-book-section={index} data-pdf-section={index}
    style={{top,minHeight:loaded?undefined:estimate}} aria-label={session.title(index)} aria-busy={!loaded}>
    {showsText&&analysis.mode==='text'&&<BookProse html={analysis.html} section={index} root={words} translation={translation} chineseVariant={chineseVariant} stream pdf/>}
    {(wantsRaster||ready)&&<div className="bk-pdf" data-ready={ready} data-background={showsText||!ready}>
      <canvas ref={canvas} role="img" aria-label={session.title(index)}/>
      <div className="textLayer" ref={layer} data-ebook-words={showsText?undefined:''}/>
    </div>}
    {!loaded&&cue&&<FolioPagePending/>}
    {failure&&<div className="bk-stream-page-error"><span>该页原版暂时无法显示</span><button className="bk-btn" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={15}/>重新载入</button></div>}
  </article>
})

export function PdfStream({session,width,height,zoom,fitPage,mode,viewport,start,request,marks,hit,onPlace,zoomAnchor,translation,active,opening,onPresented,chineseVariant='none'}:{
  translation:BookTranslationView;session:BookSession;width:number;height:number;zoom:number;fitPage:boolean;mode:ReaderPreference['pdfMode'];
  viewport:RefObject<HTMLDivElement|null>;start:ReadingPlace;request:PdfJump|null;active:number;opening:boolean;onPresented:(index:number)=>void;
  marks:Annotation[];hit:Match|null;onPlace:(place:ReadingPlace)=>void;zoomAnchor?:PdfZoomAnchor|null;chineseVariant?:ChineseVariantMode;
}){
  const pdf=Boolean(session.renderPdf)
  const [settled,setSettled]=useState<PdfZoomAnchor|null>(null)
  const focus=useRef(zoomAnchor);focus.current=zoomAnchor
  const onRasterSettled=useCallback((index:number)=>{
    if(focus.current?.section===index)setSettled(focus.current)
  },[])
  const sharpening=Boolean(zoomAnchor&&zoomAnchor!==settled)
  const estimate=pdf?Math.max(170,Math.round((fitPage?height-22:Math.max(140,width-18)*1.36)*zoom)):Math.max(400,Math.round(height*1.6))
  const config=pdf?[width,fitPage?height:0,zoom,fitPage].join(':'):String(width)
  const stream=useStreamWindow({viewport,count:session.count,width,height,estimate,config,start,request,onPlace,zoomAnchor})
  useLayoutEffect(()=>{if(zoomAnchor&&viewport.current)alignPdfZoom(viewport.current,zoomAnchor)})
  return <div className="bk-pdf-stream" style={{height:stream.height}} data-mounted-pdf-pages={pdf?stream.items.length:undefined}
    data-mounted-book-sections={stream.items.length}>
    {stream.items.map(item=>pdf?<PdfStreamPage key={item.index} translation={translation} index={item.index} top={item.start} estimate={estimate} width={width}
      height={fitPage?height:0} zoom={zoom} fitPage={fitPage} mode={mode} session={session} marks={marks} hit={hit} measure={stream.measure} onRendered={stream.renderPosition}
      cue={!opening&&active===item.index} onPresented={opening&&active===item.index?onPresented:undefined} chineseVariant={chineseVariant}
      allowRaster={!sharpening||zoomAnchor?.section===item.index} focusRequest={zoomAnchor?.section===item.index?zoomAnchor:null} onRasterSettled={onRasterSettled}/>
      :<StreamProse key={item.index} translation={translation} index={item.index} top={item.start} estimate={estimate} session={session} marks={marks}
        hit={hit} measure={stream.measure} onRendered={stream.renderPosition} cue={!opening&&active===item.index} chineseVariant={chineseVariant}
        onPresented={opening&&active===item.index?onPresented:undefined}/>)}
  </div>
}
