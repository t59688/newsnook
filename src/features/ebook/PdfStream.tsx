import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { RefreshCw } from 'lucide-react'
import { drawBookHighlights, locateTextOffset } from './annotationDom'
import type { BookSession } from './formats/contracts'
import type { PdfReadingPage } from './formats/pdfReadingText'
import type { Annotation, ReadingPlace, ReaderPreference } from './model'
import { pdfOffsets, pdfPlace, pdfTop, pdfWindow } from './pdfStreamLayout'

export type PdfJump = { seq:number; section:number; fraction:number; offset?:number }
type Match = { section:number;start:number;end:number }
type PageProps = {
  index:number; top:number; estimate:number; width:number;height:number; zoom:number; fitPage:boolean;
  mode:ReaderPreference['pdfMode']; session:BookSession; marks:Annotation[]; hit:Match|null;
  measure:(index:number,height:number)=>void; onRendered:(index:number)=>void;
}
const PdfStreamPage=memo(function PdfStreamPage({index,top,estimate,width,height,zoom,fitPage,mode,session,marks,hit,measure,onRendered}:PageProps){
  const row=useRef<HTMLElement>(null),canvas=useRef<HTMLCanvasElement>(null)
  const layer=useRef<HTMLDivElement>(null),words=useRef<HTMLDivElement>(null)
  const [analysis,setAnalysis]=useState<PdfReadingPage|null>(null)
  const [failure,setFailure]=useState(false),[ready,setReady]=useState(false),[retry,setRetry]=useState(0)
  const textMode=mode==='auto'&&analysis?.mode==='text'
  const resolved=mode==='original'||Boolean(analysis)

  useEffect(()=>{
    if(mode==='original')return
    let live=true
    void session.pdfReadingPage?.(index).then(result=>{if(live)setAnalysis(result)})
    return ()=>{live=false}
  },[mode,session,index])
  useEffect(()=>{
    if(textMode||!resolved||!session.renderPdf||!canvas.current||!layer.current||width<100)return
    const controller=new AbortController()
    setReady(false);setFailure(false)
    void session.renderPdf({index,canvas:canvas.current,layer:layer.current,width:width-18,
      height:fitPage?height-25:undefined,zoom,pixelBudget:2_500_000,signal:controller.signal}).then(()=>{
      if(!controller.signal.aborted)setReady(true)
    }).catch(()=>{if(!controller.signal.aborted)setFailure(true)})
    return ()=>controller.abort()
  },[textMode,resolved,session,index,width,height,zoom,fitPage,retry])
  const loaded=textMode||ready||failure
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
    const target=textMode?words.current:layer.current
    if(!loaded||!target)return
    drawBookHighlights(target,[...(hit?.section===index?[{from:hit.start,to:hit.end,color:'search'}]:[]),...marks.filter(m=>m.place.section===index&&m.kind!=='bookmark')])
    onRendered(index)
  },[hit,index,loaded,marks,onRendered,textMode])

  return <article ref={row} className="bk-stream-page" data-pdf-section={index} style={{top,minHeight:loaded?undefined:estimate}}
    aria-label={session.title(index)} aria-busy={!loaded}>
    {resolved&&(textMode
      ?<div className="bk-reading-prose bk-pdf-prose" ref={words} data-ebook-words="" dangerouslySetInnerHTML={{__html:analysis.html}}/>
      :<div className="bk-pdf" data-ready={ready} hidden={failure}><canvas ref={canvas} role="img" aria-label={session.title(index)}/><div className="textLayer" ref={layer} data-ebook-words=""/></div>)}
    {failure&&<div className="bk-stream-page-error"><span>该页暂时无法显示</span><button className="bk-btn" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={15}/>重新载入</button></div>}
    {loaded&&<div className="bk-stream-folio" aria-hidden="true"><span>{session.title(index)}</span></div>}
  </article>
})

export function PdfStream({session,width,height,zoom,fitPage,mode,viewport,start,request,marks,hit,onPlace}:{
  session:BookSession;width:number;height:number;zoom:number;fitPage:boolean;mode:ReaderPreference['pdfMode'];
  viewport:RefObject<HTMLDivElement|null>;start:ReadingPlace;request:PdfJump|null;
  marks:Annotation[];hit:Match|null;onPlace:(place:ReadingPlace)=>void
}){
  const estimate=Math.max(170,Math.round((fitPage?height-22:Math.max(140,width-18)*1.36)*zoom))
  const [heights,setHeights]=useState<Map<number,number>>(()=>new Map())
  const [top,setTop]=useState(0)
  const applied=useRef(-1),hover=useRef<ReadingPlace>(start),pendingText=useRef<PdfJump|null>(null)
  const previous=useRef<Float64Array|null>(null), layout=useRef<Float64Array|null>(null)
  const lastConfig=useRef(''), frame=useRef(0), programmatic=useRef(false)
  const tops=useMemo(()=>pdfOffsets(session.count,estimate,heights),[session.count,estimate,heights])
  const config=[width,height,zoom,fitPage,mode].join(':')
  const queuePlace=useCallback(()=>{
    cancelAnimationFrame(frame.current)
    frame.current=requestAnimationFrame(()=>{
      const scroller=viewport.current, current=layout.current
      if(!scroller||!current)return
      const y=scroller.scrollTop
      setTop(y)
      if(programmatic.current)return
      const atEnd=y>0&&scroller.scrollHeight-y-scroller.clientHeight<=2
      const place=atEnd?{section:current.length-2,fraction:1}:pdfPlace(current,y,scroller.clientHeight)
      if (Math.abs(place.fraction-hover.current.fraction)>.006||place.section!==hover.current.section) {
        pendingText.current=null
        hover.current=place;onPlace(place)
      }
    })
  },[onPlace,viewport])
  const measure=useCallback((index:number,value:number)=>{
    const height=Math.max(52,Math.ceil(value))
    setHeights(old=>{
      if(old.get(index)===height)return old
      const next=new Map(old);next.set(index,height);return next
    })
  },[])

  useLayoutEffect(()=>{
    const scroller=viewport.current
    if(!scroller||width<100)return
    layout.current=tops
    if(lastConfig.current!==config){
      const change=lastConfig.current!==''
      lastConfig.current=config
      if(change){setHeights(new Map());return}
    }
    const wanted=request&&request.seq!==applied.current
    if(wanted){
      applied.current=request.seq
      hover.current={section:request.section,fraction:request.fraction,textOffset:request.offset}
      pendingText.current=request.offset!==undefined?request:null
    }
    const old=previous.current
    const initial=old===null
    const prior=hover.current
    // Preserve the visible PDF page when pages ahead/behind acquire real heights.
    const anchorChanged=!old||pdfTop(old,prior)!==pdfTop(tops,prior)
    if(wanted||initial||anchorChanged){
      const y=pdfTop(tops,prior)
      programmatic.current=true
      scroller.scrollTop=y
      setTop(scroller.scrollTop)
      requestAnimationFrame(()=>{programmatic.current=false})
    }
    previous.current=tops
  },[config,request,tops,viewport,width])
  useEffect(()=>{
    const scroller=viewport.current
    if(!scroller)return
    scroller.addEventListener('scroll',queuePlace,{passive:true})
    return ()=>{scroller.removeEventListener('scroll',queuePlace);cancelAnimationFrame(frame.current)}
  },[queuePlace,viewport])

  const onRendered=useCallback((index:number)=>{
    const scroller=viewport.current,anchor=pendingText.current
    if(!scroller||anchor?.section!==index||anchor.offset===undefined)return
    const target=scroller.querySelector<HTMLElement>('[data-pdf-section="'+index+'"] [data-ebook-words]')
    const marker=target&&locateTextOffset(target,anchor.offset)
    if(marker){
      pendingText.current=null
      const y=marker.top-scroller.getBoundingClientRect().top+scroller.scrollTop-32
      scroller.scrollTop=Math.max(0,y)
    }
  },[viewport])
  useLayoutEffect(()=>{if(request?.offset!==undefined)onRendered(request.section)},[onRendered,request,top])

  const indices=pdfWindow(tops,top,height)
  return <div className="bk-pdf-stream" style={{height:tops[session.count]}} data-mounted-pdf-pages={indices.length}>
    {indices.map(index=><PdfStreamPage key={index} index={index} top={tops[index]} estimate={estimate} width={width}
      height={height} zoom={zoom} fitPage={fitPage} mode={mode} session={session} marks={marks} hit={hit} measure={measure} onRendered={onRendered}/>)}
  </div>
}
