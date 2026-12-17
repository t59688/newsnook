import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { locateTextOffset } from './annotationDom'
import type { ReadingPlace } from './model'
import type { PdfZoomAnchor } from './pdfZoomGeometry'

export type StreamJump={seq:number;section:number;fraction:number;offset?:number;anchor?:string}

export function useStreamWindow({viewport,count,width,height,estimate,config,start,request,onPlace,zoomAnchor}:{
  viewport:RefObject<HTMLDivElement|null>;count:number;width:number;height:number;estimate:number;config:string;
  start:ReadingPlace;request:StreamJump|null;onPlace:(place:ReadingPlace)=>void;zoomAnchor?:PdfZoomAnchor|null
}){
  const position=useRef(start),marked=useRef<StreamJump|null>(null)
  const restore=useRef<ReadingPlace|null>(null),seq=useRef(-1),lastConfig=useRef('')
  const frame=useRef(0),measureFrame=useRef(0),programmed=useRef(0)
  const moving=useRef(false),idle=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pending=useRef(new Map<number,number>())
  const update=useRef(onPlace);update.current=onPlace
  const zooming=useRef(Boolean(zoomAnchor));zooming.current=Boolean(zoomAnchor)
  const focusSection=zoomAnchor?.section
  const rangeExtractor=useCallback((range:Range)=>{
    const items=defaultRangeExtractor(range)
    return focusSection!==undefined&&focusSection<range.count&&!items.includes(focusSection)?
      [...items,focusSection].sort((a,b)=>a-b):items
  },[focusSection])
  const getScrollElement=useCallback(()=>viewport.current,[viewport])
  const estimateSize=useCallback(()=>estimate,[estimate])
  const virtual=useVirtualizer<HTMLDivElement,HTMLElement>({
    count,getScrollElement,estimateSize,gap:14,overscan:1,useFlushSync:false,rangeExtractor,
    initialRect:{width,height},
    initialOffset:()=>start.section*(estimate+14)+start.fraction*estimate,
  })
  virtual.shouldAdjustScrollPositionOnItemSizeChange=(item,_,instance)=>!zooming.current&&!moving.current&&item.end<=(instance.scrollOffset??0)

  const jumpTo=useCallback((place:ReadingPlace)=>{
    const node=viewport.current
    const base=virtual.getOffsetForIndex(place.section,'start')?.[0]
    if(base===undefined||!node)return
    const item=virtual.getVirtualItems().find(row=>row.index===place.section)
    const y=base+(item?.size??virtual.options.estimateSize(place.section))*place.fraction
    programmed.current=performance.now()+68
    virtual.scrollToOffset(y,{align:'start'})
  },[viewport,virtual])

  const flushMeasurements=useCallback(()=>{
    const node=viewport.current
    if(!node||!pending.current.size)return
    const first=moving.current?(virtual.getVirtualItemForOffset(node.scrollTop)?.index??0):0
    pending.current.forEach((size,index)=>{
      // Preserve the browser's own fling. Measurements above the current
      // window are applied only once movement has settled.
      if(index<first)return
      virtual.resizeItem(index,size)
      pending.current.delete(index)
      if(restore.current?.section===index&&!moving.current){
        const place=restore.current
        restore.current=null
        requestAnimationFrame(()=>{if(!moving.current&&viewport.current&&position.current.section===place.section)jumpTo(place)})
      }
    })
  },[jumpTo,viewport,virtual])

  const measure=useCallback((index:number,value:number)=>{
    pending.current.set(index,Math.max(52,Math.ceil(value)))
    if(!measureFrame.current)measureFrame.current=requestAnimationFrame(()=>{
      measureFrame.current=0
      flushMeasurements()
    })
  },[flushMeasurements])

  const renderPosition=useCallback((section:number)=>{
    const node=viewport.current,jump=marked.current
    if(!node||!jump||jump.section!==section)return
    const rows=node.querySelector<HTMLElement>('[data-book-section="'+section+'"] [data-ebook-words]')
    if(!rows)return
    const anchor=jump.anchor&&Array.from(rows.querySelectorAll('[data-ebook-anchor]')).find(el=>el.getAttribute('data-ebook-anchor')===jump.anchor)
    const marker=(anchor||undefined)?.getBoundingClientRect()??(jump.offset===undefined?undefined:locateTextOffset(rows,jump.offset))
    if(!marker)return
    marked.current=null;restore.current=null
    programmed.current=performance.now()+68
    node.scrollTop=Math.max(0,marker.top-node.getBoundingClientRect().top+node.scrollTop-28)
  },[viewport])

  useLayoutEffect(()=>{
    if(width<100)return
    const first=lastConfig.current===''
    const resized=!first&&lastConfig.current!==config
    lastConfig.current=config
    const seek=request&&request.seq!==seq.current?request:null
    if(resized){pending.current.clear();virtual.measure()}
    if(!first&&!resized&&!seek)return
    if(resized&&zooming.current&&!seek){restore.current=null;moving.current=false;clearTimeout(idle.current);return}
    if(seek){
      seq.current=seek.seq
      position.current={section:seek.section,fraction:seek.fraction,textOffset:seek.offset}
      marked.current=seek.anchor||seek.offset!==undefined?seek:null
    }
    if(resized||seek||first&&position.current.fraction>0)restore.current=position.current
    moving.current=false;clearTimeout(idle.current)
    jumpTo(position.current)
    if(seek)renderPosition(seek.section)
  },[config,request,width,virtual,jumpTo,renderPosition])

  useEffect(()=>{
    const node=viewport.current
    if(!node)return
    const onScroll=()=>{
      if(frame.current)return
      frame.current=requestAnimationFrame(()=>{
        frame.current=0
        if(zooming.current||node.dataset.pdfTouchZoom==='true'||performance.now()<=programmed.current)return
        const y=node.scrollTop
        const atEnd=y>0&&node.scrollHeight-y-node.clientHeight<=2
        const marker=y+Math.min(64,node.clientHeight*.11)
        const current=virtual.getVirtualItemForOffset(marker)
        if(!current)return
        moving.current=true;restore.current=null;clearTimeout(idle.current)
        const place:ReadingPlace=atEnd?{section:count-1,fraction:1}:{
          section:current.index,fraction:Math.max(0,Math.min(1,(y-current.start)/current.size)),
        }
        if(place.section!==position.current.section||Math.abs(place.fraction-position.current.fraction)>.006){
          position.current=place;marked.current=null;update.current(place)
        }
        idle.current=setTimeout(()=>{moving.current=false;flushMeasurements()},140)
      })
    }
    node.addEventListener('scroll',onScroll,{passive:true})
    return ()=>{node.removeEventListener('scroll',onScroll);cancelAnimationFrame(frame.current);cancelAnimationFrame(measureFrame.current);clearTimeout(idle.current)}
  },[count,viewport,virtual,flushMeasurements])

  return {items:virtual.getVirtualItems(),height:virtual.getTotalSize(),measure,renderPosition}
}
