import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { BookProse } from './BookProse'
import { FolioPagePending } from './FolioLoading'
import type { BookTranslationView } from './useBookTranslation'
import { drawBookHighlights } from './annotationDom'
import type { BookChapter, BookSession } from './formats/contracts'
import type { Annotation, ChineseVariantMode } from './model'

export const StreamProse=memo(function StreamProse({translation,index,top,estimate,session,marks,hit,measure,onRendered,cue,onPresented,chineseVariant='none'}:{
  translation:BookTranslationView;index:number;top:number;estimate:number;session:BookSession;marks:Annotation[];
  hit:{section:number;start:number;end:number}|null;measure:(section:number,height:number)=>void;
  onRendered:(section:number)=>void;cue:boolean;onPresented?:(section:number)=>void;chineseVariant?:ChineseVariantMode;
}){
  const row=useRef<HTMLElement>(null),words=useRef<HTMLDivElement>(null)
  const [chapter,setChapter]=useState<BookChapter|null>(null),[failure,setFailure]=useState(false),[retry,setRetry]=useState(0)
  useEffect(()=>{
    let live=true,loaded:BookChapter|undefined
    setFailure(false)
    void session.chapter(index).then(value=>{
      if(!live){value.dispose?.();return}
      loaded=value;setChapter(value)
    }).catch(()=>{if(live)setFailure(true)})
    return ()=>{live=false;loaded?.dispose?.()}
  },[session,index,retry])
  useLayoutEffect(()=>{
    if(chapter||failure)onPresented?.(index)
  },[chapter,failure,index,onPresented])
  useLayoutEffect(()=>{
    const node=row.current
    if(!node||!(chapter||failure))return
    const read=()=>measure(index,node.getBoundingClientRect().height)
    read()
    const observer=new ResizeObserver(read);observer.observe(node)
    return ()=>observer.disconnect()
  },[chapter,failure,index,measure])
  useLayoutEffect(()=>{
    if(!chapter||!words.current)return
    drawBookHighlights(words.current,[...(hit?.section===index?[{from:hit.start,to:hit.end,color:'search'}]:[]),...marks.filter(a=>a.place.section===index&&a.kind!=='bookmark')])
    onRendered(index)
  },[chapter,hit,index,marks,onRendered])

  return <article ref={row} className="bk-stream-page bk-stream-chapter" data-book-section={index}
    style={{top,minHeight:chapter||failure?undefined:estimate}} aria-label={session.title(index)} aria-busy={!chapter&&!failure}>
    {chapter?<BookProse html={chapter.html} section={index} root={words} translation={translation} chineseVariant={chineseVariant} stream/>:failure?<div className="bk-stream-page-error"><span>此节暂时无法显示</span><button className="bk-btn" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={15}/>重新载入</button></div>
      :cue&&<FolioPagePending/>}
  </article>
})
