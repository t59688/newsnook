import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type TouchEvent } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { ArrowLeft, Bookmark, BookOpen, BookOpenText, ChevronLeft, ChevronRight, Copy, Headphones, Highlighter, Languages, ListTree, LockKeyhole, Maximize, Minimize, Search, Settings2, Share2, StickyNote, Trash2, X } from 'lucide-react'

import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import { exportMarkdownFile } from '../../lib/articleMarkdown'
import { addVolumePageTurnListener, setVolumePageTurnEnabled } from '../../lib/volumePageTurn'
import { useBookPreference } from './preference'
import { ensureCustomFontLoaded } from './customFonts'
import { recordReadingSeconds } from './readingStats'
import { BookLookupSheet, type BookLookupRequest } from './BookLookupSheet'
import { QuoteCardSheet, type QuoteCardPayload } from './QuoteCardSheet'
import { BookTtsBar, isEbookReadAloudActive } from './BookTtsBar'
import { getReadAloudService } from '../readAloud/service'
import type { ReadAloudPrefs } from '../readAloud/types'
import { capturedSelection, drawBookHighlights, locateTextOffset, type TextAnchor } from './annotationDom'
import { PdfStream, type PdfJump } from './PdfStream'
import { ReadingStatus } from './ReadingWindow'
import { useReadingWindow } from './useReadingWindow'
import { boundPdfZoom, readingGesture } from './readerInteraction'
import { animatePageTurn, createScrollAnimator } from './readerMotion'
import { alignPdfZoom, beginPdfPinch, pdfZoomFocus, type PdfPinch } from './pdfViewportZoom'
import { PDF_ZOOM_EDGE_RATE, type PdfZoomAnchor } from './pdfZoomGeometry'
import type { PdfReadingPage } from './formats/pdfReadingText'
import { BookPanel } from './BookPanel'
import { ReaderContents } from './ReaderContents'
import { ReaderAppearance } from './ReaderAppearance'
import { FolioPagePending, FolioReaderLoading } from './FolioLoading'
import { BookSearchField } from './BookSearchField'
import { BookProse } from './BookProse'
import { BookTranslationPanel } from './BookTranslationPanel'
import { useBookTranslation } from './useBookTranslation'
import type { TranslationPrefs } from '../translation/types'
import { openEbookSession } from './importBooks'
import { bookPositionLabel, clampPlace, formatProgress, isDarkHexColor, normalizeHexColor, textMatches, type Annotation, type Book, type MarkColor, type ReaderPreference, type ReadingPlace } from './model'
import { booksRepository } from './repository'
import type { BookChapter, BookSession } from './formats/contracts'

type Sheet='toc'|'search'|'marks'|'style'|'note'|'translation'|null
type SearchResult={section:number;start:number;end:number;snippet:string}
type Jump={fraction:number;anchor?:string;offset?:number}
type PdfPresentation={kind:'raster';index:number}|{kind:'text';index:number;html:string}

function BookReaderNotice({message,onClear}:{message:string;onClear:(s:string)=>void}){
  useEffect(()=>{
    if(!message)return
    const timer=setTimeout(()=>onClear(''),2700)
    return ()=>clearTimeout(timer)
  },[message,onClear])
  return <p className={message?'bk-reader-notice':'bk-sr'} role="status">{message}</p>
}
const colorNames:Record<MarkColor,string>={amber:'琥珀',jade:'青玉',peach:'浅桃'}
function progressMessage(err:unknown){
  const message=err instanceof Error?err.message:'暂时无法读取此书。'
  if(/\.withResolvers is not a function|failed to fetch dynamically imported module/i.test(message))
    return '此设备的阅读组件暂不可用。请更新 Android System WebView 或浏览器后重试。'
  return message
}

function readingSize(root:HTMLElement,paged:boolean){return paged ? root.scrollWidth-root.clientWidth : root.scrollHeight-root.clientHeight}
function getFraction(root:HTMLElement,paged:boolean){
  const max=readingSize(root,paged)
  return max<=1?1:Math.min(1,Math.max(0,(paged?Math.abs(root.scrollLeft):root.scrollTop)/max))
}

export default function BookReader({book,onClose,translationPrefs,onTranslationSettings,readAloudPrefs,onReadAloudPrefsChange,onReadAloudSettings}:{
  book:Book;onClose:()=>void;translationPrefs:TranslationPrefs;onTranslationSettings:()=>void;
  readAloudPrefs?:ReadAloudPrefs;onReadAloudPrefsChange?:(next:ReadAloudPrefs)=>void;onReadAloudSettings?:()=>void;
}){
  const [prefs,update]=useBookPreference(), [session,setSession]=useState<BookSession|null>(null)
  const [chapter,setChapter]=useState<BookChapter|null>(null), [index,setIndex]=useState(book.place.section)
  const [fraction,setFraction]=useState(book.place.fraction), [error,setError]=useState('')
  const [loading,setLoading]=useState(true), [retry,setRetry]=useState(0)
  const [sheet,setSheet]=useState<Sheet>(null), [annotations,setAnnotations]=useState<Annotation[]>([])
  const translationPanelOpen=sheet==='translation'
  const [status,setStatus]=useState(''), [zoom,setZoom]=useState(1), [width,setWidth]=useState(0), [height,setHeight]=useState(0)
  const [selection,setSelection]=useState<TextAnchor|null>(null), [activeMark,setActiveMark]=useState<Annotation|null>(null), [note,setNote]=useState(''), [noteColor,setNoteColor]=useState<MarkColor>('amber')
  const [lookupReq,setLookupReq]=useState<BookLookupRequest|null>(null), [quoteCard,setQuoteCard]=useState<QuoteCardPayload|null>(null)
  const [ttsOpen,setTtsOpen]=useState(()=>isEbookReadAloudActive(getReadAloudService().getSnapshot(),book.id)), [customFontFamily,setCustomFontFamily]=useState<string|null>(null)
  const [editItem,setEditItem]=useState<Annotation|null>(null)
  const [query,setQuery]=useState(''), [finds,setFinds]=useState<SearchResult[]>([]), [searching,setSearching]=useState(false)
  const [searchProgress,setSearchProgress]=useState(0), [selectedHit,setSelectedHit]=useState<SearchResult|null>(null)
  const [readerChrome,setReaderChrome]=useState(!prefs.immersed)
  const [immersive,setImmersive]=useState(prefs.immersed)
  const [textVersion,setTextVersion]=useState(0)
  const [pdfPage,setPdfPage]=useState<{index:number;content:PdfReadingPage}|null>(null)
  const [pdfPresentation,setPdfPresentation]=useState<PdfPresentation|null>(null)
  const [pdfRasterRetry,setPdfRasterRetry]=useState(0)
  const lastWarmFrom=useRef(book.place.section),turnDirection=useRef(1)
  const pdfTurnAbort=useRef<AbortController|null>(null)
  const [pdfFits,setPdfFits]=useState<Record<'continuous'|'single','width'|'page'>>({continuous:'width',single:'page'})
  const [zoomAnchor,setZoomAnchor]=useState<PdfZoomAnchor|null>(null)
  useReadingWindow(immersive,prefs.keepAwake)
  const [password,setPassword]=useState<{wrong:boolean;value:string}|null>(null)
  const passwordReply=useRef<((p:string|undefined)=>void)|null>(null)
  const viewport=useRef<HTMLDivElement>(null), prose=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null), textLayer=useRef<HTMLDivElement>(null)
  const position=useRef(book.place), jump=useRef<Jump|null>({fraction:book.place.fraction,offset:book.place.textOffset})
  const [pdfRequest,setPdfRequest]=useState<PdfJump|null>(()=>book.place.textOffset===undefined?null:{seq:0,section:book.place.section,fraction:book.place.fraction,offset:book.place.textOffset})
  const pdfSequence=useRef(0), notePosition=useRef<ReadingPlace|null>(null)
  const hasPosition=useRef(false)
  const pendingSave=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pointer=useRef<{x:number;y:number;at:number;id:number}|null>(null)
  const mousePan=useRef<{id:number;x:number;y:number;left:number;top:number;moved:boolean}|null>(null)
  const pinch=useRef<PdfPinch|null>(null)
  const scrollAnim=useRef(createScrollAnimator())
  const pageTurnAnim=useRef<ReturnType<typeof animatePageTurn>>(null)
  const chapterTurnDir=useRef<1|-1|0>(0)
  useEffect(()=>()=>{pinch.current?.clear();scrollAnim.current.cancel();pageTurnAnim.current?.pause()},[])
  const chainedTouch=useRef(false)
  const pagedTouch=useRef<{x:number;y:number;scroll:number;max:number;at:number}|null>(null)
  const isPdf=book.format==='pdf'
  const translation=useBookTranslation(translationPrefs,session,index,prefs.pdfMode)
  const pdfContent=pdfPage?.index===index?pdfPage.content:undefined
  const pdfReflow=isPdf&&prefs.pdfMode==='auto'&&pdfContent?.mode==='text'&&prefs.pdfFlow!=='continuous'
  const translationFixed=isPdf&&(prefs.pdfMode==='original'||pdfContent?.mode==='original'||translation.current?.placement==='sheet')
  const continuous=isPdf?prefs.pdfFlow==='continuous':prefs.flow==='scroll'
  const modeResolved=!isPdf||prefs.pdfMode==='original'||Boolean(pdfContent)||!continuous&&Boolean(pdfPresentation)
  const fixed=isPdf&&!pdfReflow, paged=!isPdf&&prefs.flow==='page'
  const readPercent=(place:ReadingPlace,n:number)=>formatProgress(isPdf&&!continuous?{...place,fraction:1}:place,n)
  const title=session?.title(index)||book.title
  const holdingPdf=isPdf&&!continuous&&!error&&Boolean(pdfPresentation&&(loading||pdfPresentation.index!==index))
  const displayedPdfText=pdfReflow&&pdfContent?.mode==='text'?{index,html:pdfContent.html}:
    holdingPdf&&pdfPresentation?.kind==='text'?pdfPresentation:null
  const presentedIndex=holdingPdf&&pdfPresentation?pdfPresentation.index:index
  const presentedTitle=session?.title(presentedIndex)||title
  const pdfFitKey=continuous?'continuous':'single'
  const pdfFit=pdfFits[pdfFitKey]
  const pdfWidth=width-18,pdfHeight=pdfFit==='page'?height-20:undefined
  const pdfPixelBudget=zoom>1?4_000_000:2_200_000
  const count=session?.count??0
  const progress= !session ? book.progress : readPercent({section:index,fraction},session.count)
  const bookmark=annotations.find(a=>a.kind==='bookmark'&&a.place.section===index&&
    (isPdf||Math.abs(a.place.fraction-fraction)<0.075))
  const updateMarks=useCallback(async()=>setAnnotations(await booksRepository.annotations(book.id)),[book.id])

  useEffect(()=>{
    setLoading(true);setError('');setSession(null);setChapter(null);setPdfPage(null);setPdfPresentation(null)
    lastWarmFrom.current=book.place.section;turnDirection.current=1
    let active=true, opened:BookSession|undefined
    const ask=(wrong:boolean)=>new Promise<string|undefined>(resolve=>{
      if(!active){resolve(undefined);return}
      passwordReply.current=resolve;setPassword({wrong,value:''})
    })
    void openEbookSession(book,ask).then(result=>{
      if(!active){result.dispose();return}
      opened=result
      position.current=clampPlace(position.current,result.count)
      setIndex(position.current.section);setSession(result)
      void booksRepository.update(book.id,{openedAt:Date.now()}).catch(()=>setStatus('暂时无法保存阅读记录。'))
    }).catch((err:unknown)=>{if(active){setLoading(false);setError(progressMessage(err))}})
    void updateMarks().catch(()=>{if(active)setStatus('标记暂时无法载入。')})
    return ()=>{active=false;opened?.dispose();passwordReply.current?.(undefined);passwordReply.current=null}
  },[book,retry,updateMarks])

  useEffect(()=>{
    const root=viewport.current
    if(!root)return
    const measure=()=>{setWidth(root.clientWidth);setHeight(root.clientHeight)}
    measure()
    const observer=new ResizeObserver(measure);observer.observe(root)
    return ()=>observer.disconnect()
  },[])

  const savePosition=useCallback(()=>{
    if(!hasPosition.current || !session)return
    const place={...position.current}
    void booksRepository.update(book.id,{place,progress:formatProgress(isPdf&&!continuous?{...place,fraction:1}:place,session.count),openedAt:Date.now()})
      .catch(()=>setStatus('阅读位置未保存，请检查设备存储。'))
  },[book.id,isPdf,continuous,session])

  useEffect(()=>{
    if(!prefs.customFontId){setCustomFontFamily(null);return}
    let active=true
    void ensureCustomFontLoaded(prefs.customFontId).then(family=>{if(active)setCustomFontFamily(family)})
    return ()=>{active=false}
  },[prefs.customFontId])

  useEffect(()=>{
    let started=Date.now()
    const flush=()=>{
      const now=Date.now()
      const elapsed=Math.floor((now-started)/1000)
      started=now
      if(elapsed>0&&document.visibilityState!=='hidden')recordReadingSeconds(book.id,elapsed)
    }
    const timer=setInterval(flush,15_000)
    const onVis=()=>{
      if(document.visibilityState==='hidden')flush()
      else started=Date.now()
    }
    document.addEventListener('visibilitychange',onVis)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVis);flush()}
  },[book.id])

  const stepRef=useRef<(dir:1|-1,turnPdf?:boolean)=>void>(()=>{})
  useEffect(()=>{
    const enabled=prefs.volumeTurn&&!sheet&&!password&&!lookupReq&&!quoteCard
    void setVolumePageTurnEnabled(enabled)
    if(!enabled)return
    let cleanup:(()=>void)|undefined, live=true
    void addVolumePageTurnListener(direction=>{
      if(live)stepRef.current(direction==='next'?1:-1,isPdf&&!continuous)
    }).then(unsub=>{if(live)cleanup=unsub;else unsub()})
    return ()=>{live=false;cleanup?.();void setVolumePageTurnEnabled(false)}
  },[continuous,isPdf,lookupReq,password,prefs.volumeTurn,quoteCard,sheet])

  useEffect(()=>{
    const onHidden=()=>{if(document.visibilityState==='hidden')savePosition()}
    window.addEventListener('pagehide',savePosition)
    document.addEventListener('visibilitychange',onHidden)
    return ()=>{
      clearTimeout(pendingSave.current)
      savePosition();window.removeEventListener('pagehide',savePosition)
      document.removeEventListener('visibilitychange',onHidden)
    }
  },[savePosition])

  const onStreamPresented=useCallback((section:number)=>{
    if(position.current.section===section){
      hasPosition.current=true
      setLoading(false)
    }
  },[])
  const onContinuousPlace=useCallback((place:ReadingPlace)=>{
    hasPosition.current=true
    position.current=place
    setIndex(place.section);setFraction(place.fraction)
    clearTimeout(pendingSave.current)
    pendingSave.current=setTimeout(savePosition,260)
  },[savePosition])

  const move=useCallback((to:number,next:Jump={fraction:0},layoutOnly=false)=>{
    if(!session)return
    const safe=Math.min(session.count-1,Math.max(0,to|0))
    if(!layoutOnly){
      if(isPdf)setZoomAnchor(null)
      setSelection(null);notePosition.current=null
      window.getSelection()?.removeAllRanges()
    }
    if(continuous){
      const place={section:safe,fraction:next.fraction,textOffset:next.offset}
      setPdfRequest({seq:++pdfSequence.current,section:safe,fraction:next.fraction,offset:next.offset,anchor:next.anchor})
      onContinuousPlace(place)
      return
    }
    jump.current=next
    const requested=position.current.section
    if(safe!==index||safe!==requested){
      if(isPdf&&safe!==requested)pdfTurnAbort.current?.abort()
      hasPosition.current=false
      position.current={section:safe,fraction:next.fraction,textOffset:next.offset}
      setIndex(safe);setFraction(next.fraction)
      if(!isPdf)setLoading(true)
      else if(safe===index)restorePosition()
    }else restorePosition()
    function restorePosition(){
      const root=viewport.current, words=fixed?textLayer.current:prose.current
      if(!root||!words||!jump.current)return
      const pending=jump.current, rect=root.getBoundingClientRect()
      const element=pending.anchor ? Array.from(words.querySelectorAll('[data-ebook-anchor]')).find(el=>el.getAttribute('data-ebook-anchor')===pending.anchor) : undefined
      const targeted=element?.getBoundingClientRect() ?? (pending.offset!==undefined?locateTextOffset(words,pending.offset):undefined)
      if(paged) root.scrollLeft=targeted ? Math.floor((targeted.left-rect.left+root.scrollLeft)/root.clientWidth)*root.clientWidth : Math.round(pending.fraction*readingSize(root,true)/root.clientWidth)*root.clientWidth
      else root.scrollTop=targeted ? Math.max(0,targeted.top-rect.top+root.scrollTop-48) : pending.fraction*readingSize(root,false)
      jump.current=null
      hasPosition.current=true
      const current=fixed&&readingSize(root,false)<=1?1:getFraction(root,paged)
      const actual=Math.max(0,readingSize(root,paged))<=1 && pending.fraction===0&&!fixed&&session&&index<session.count-1 ? 0 : current
      position.current={section:index,fraction:actual,textOffset:pending.offset}
      setFraction(actual)
      savePosition()
    }
  },[index,fixed,paged,isPdf,session,savePosition,continuous,onContinuousPlace])

  useEffect(()=>{
    if(!session||isPdf||continuous)return
    let active=true, loaded:BookChapter|undefined
    setLoading(true);setError('');setChapter(null);setSelection(null)
    void session.chapter(index).then(value=>{
      if(!active){value.dispose?.();return}
      loaded=value;setChapter(value);setLoading(false)
    }).catch((err:unknown)=>{if(active){setError(progressMessage(err));setLoading(false)}})
    return ()=>{active=false;loaded?.dispose?.()}
  },[isPdf,continuous,index,session])

  useEffect(()=>{
    if(!session?.pdfReadingPage||continuous&&!translationPanelOpen||prefs.pdfMode==='original')return
    let live=true
    void session.pdfReadingPage(index).then(content=>{
      if(live)setPdfPage({index,content})
    })
    return ()=>{live=false}
  },[continuous,index,prefs.pdfMode,session,translationPanelOpen])

  useEffect(()=>{
    if(continuous){if(session)setError('');return}
    if(pdfReflow&&pdfContent?.mode==='text'){
      setLoading(false);setError('');setPdfPresentation({kind:'text',index,html:pdfContent.html})
    }
  },[pdfReflow,pdfContent,continuous,index,session])

  useEffect(()=>{
    if(continuous||!fixed||!modeResolved||!session?.renderPdf||!canvas.current||!textLayer.current||pdfWidth<82)return
    const controller=new AbortController()
    pdfTurnAbort.current=controller
    setLoading(true);setError('');setSelection(null)
    const args={index,canvas:canvas.current,layer:textLayer.current,width:pdfWidth,height:pdfHeight,zoom,
      pixelBudget:pdfPixelBudget,signal:controller.signal,onTextReady:()=>{if(!controller.signal.aborted)setTextVersion(v=>v+1)}}
    void session.renderPdf(args).then(()=>{
      if(controller.signal.aborted)return
      setPdfPresentation({kind:'raster',index});setLoading(false)
    }).catch((err:unknown)=>{if(!controller.signal.aborted){setError(progressMessage(err));setLoading(false)}})
    return ()=>{controller.abort();if(pdfTurnAbort.current===controller)pdfTurnAbort.current=null}
  },[continuous,fixed,modeResolved,index,session,pdfWidth,pdfHeight,pdfPixelBudget,pdfRasterRetry,zoom])
  useEffect(()=>{
    if(continuous||loading||error||pdfPresentation?.index!==index||!session?.warmPdf||zoom>1||pdfWidth<82)return
    if(index!==lastWarmFrom.current){
      turnDirection.current=index===lastWarmFrom.current-1?-1:1
      lastWarmFrom.current=index
    }
    const next=index+turnDirection.current
    if(next<0||next>=session.count)return
    const timer=setTimeout(()=>{
      const args={index:next,width:pdfWidth,height:pdfHeight,zoom,pixelBudget:pdfPixelBudget}
      if(prefs.pdfMode==='original')session.warmPdf?.(args)
      else void session.pdfReadingPage?.(next).then(page=>{
        if(!aborted&&page.mode==='original')session.warmPdf?.(args)
      }).catch(()=>{})
    },34)
    let aborted=false
    return ()=>{aborted=true;clearTimeout(timer)}
  },[continuous,error,index,loading,pdfPresentation,pdfWidth,pdfHeight,pdfPixelBudget,prefs.pdfMode,session,zoom])

  useLayoutEffect(()=>{
    if(!continuous&&zoomAnchor&&viewport.current)alignPdfZoom(viewport.current,zoomAnchor)
  })
  useLayoutEffect(()=>{
    if(continuous||loading||error||!session)return
    const root=fixed?textLayer.current:prose.current
    if(!root)return
    const active=annotations.filter(a=>a.place.section===index && a.kind!=='bookmark')
    drawBookHighlights(root,[...(selectedHit&&selectedHit.section===index?[{from:selectedHit.start,to:selectedHit.end,color:'search'}]:[]),...active])
    if(zoomAnchor||fixed&&jump.current?.offset!==undefined&&root.dataset.pdfTextReady==='pending')return
    if(jump.current)move(index,jump.current,true)
    else if(!hasPosition.current)move(index,{fraction:position.current.fraction,offset:position.current.textOffset},true)
  },[annotations,chapter,continuous,error,fixed,height,immersive,index,loading,move,pdfContent,prefs.size,prefs.lineHeight,prefs.margin,prefs.font,selectedHit,session,textVersion,width,zoomAnchor])

  useLayoutEffect(()=>{
    if(continuous||loading||error||!session)return
    const dir=chapterTurnDir.current
    if(!dir)return
    chapterTurnDir.current=0
    const target=fixed?canvas.current?.parentElement??null:prose.current
    pageTurnAnim.current?.pause()
    pageTurnAnim.current=animatePageTurn(target,dir,prefs.motion==='smooth')
  },[chapter,continuous,error,fixed,index,loading,pdfContent,prefs.motion,session])

  const scrollChanged=()=>{
    const root=viewport.current
    if(continuous||!root||loading||!hasPosition.current||zoomAnchor||root.dataset.pdfTouchZoom==='true')return
    const f=isPdf&&!fixed&&readingSize(root,false)<=1?0:getFraction(root,paged)
    position.current={section:index,fraction:f}
    // Avoid per-frame React re-renders during immersive scrolling; sync chrome immediately when visible or on settle.
    if(readerChrome)setFraction(f)
    clearTimeout(pendingSave.current)
    pendingSave.current=setTimeout(()=>{setFraction(position.current.fraction);savePosition()},260)
  }

  function step(direction:1|-1,turnPdfPage=false){
    const pdfTurn=isPdf&&!continuous&&(turnPdfPage||fixed)
    if(!session||!viewport.current||loading&&!pdfTurn)return
    const root=viewport.current
    const smooth=prefs.motion==='smooth'
    if(continuous&&!turnPdfPage){scrollAnim.current.to(root,'top',root.scrollTop+root.clientHeight*.86*direction,smooth,220);return}
    if(!turnPdfPage&&paged){
      const x=root.scrollLeft
      if(direction>0?x < root.scrollWidth-root.clientWidth-4:x>4){
        const pageWidth=root.clientWidth
        const targetPage=Math.round(x/pageWidth)+direction
        scrollAnim.current.to(root,'left',targetPage*pageWidth,smooth,205)
        return
      }
    }else if(!turnPdfPage&&!fixed){
      const y=root.scrollTop
      if(direction>0? y < root.scrollHeight-root.clientHeight-4:y>4){
        scrollAnim.current.to(root,'top',y+root.clientHeight*.87*direction,smooth,220)
        return
      }
    }
    // Rapid PDF taps advance the requested target, not a stale React render or last raster.
    const cursor=pdfTurn?position.current.section:index
    if(direction>0&&cursor<session.count-1){chapterTurnDir.current=1;move(cursor+1)}
    else if(direction<0&&cursor>0){chapterTurnDir.current=-1;move(cursor-1,{fraction:isPdf?0:1})}
    else if(direction>0){position.current={section:cursor,fraction:1};setFraction(1);savePosition();setStatus('已读到全书末尾。')}
  }
  stepRef.current=step

  useEffect(()=>{
    const readSelection=()=>{
      const selected=window.getSelection()
      if(!selected||selected.isCollapsed){
        setSelection(current=>current?null:current)
        return
      }
      const origin=selected.anchorNode instanceof Element?selected.anchorNode:selected.anchorNode?.parentElement
      const rendered=origin?.closest<HTMLElement>('[data-book-section] [data-ebook-words]')
      const node=continuous?rendered:fixed?textLayer.current:prose.current
      const next=node&&capturedSelection(node)
      if(next){
        const section=Number(rendered?.closest<HTMLElement>('[data-book-section]')?.dataset.bookSection)
        notePosition.current=continuous&&Number.isInteger(section)?{section,fraction:section===position.current.section?position.current.fraction:0,textOffset:next.from}:null
        setActiveMark(null)
        setSelection(next)
      }
    }
    document.addEventListener('selectionchange',readSelection)
    return ()=>document.removeEventListener('selectionchange',readSelection)
  },[continuous,fixed])

  useEffect(()=>{
    if(!session||!query.trim()||sheet!=='search'){setSearching(false);return}
    let canceled=false
    setFinds([]);setSearching(true);setSearchProgress(0)
    const timer=setTimeout(()=>{
      void(async()=>{
        const found: SearchResult[]=[]
        for(let i=0;i<session.count&&!canceled&&found.length<120;i++){
          const section=i
          const raw=await session.text(section).catch(()=>'')
          if(canceled)break
          found.push(...textMatches(raw,query,Math.min(20,120-found.length)).map(({start,end,snippet})=>({section,start,end,snippet})))
          if(found.length!==0&&i%4===0)setFinds([...found])
          if(i%4===0)setSearchProgress((i+1)/session.count)
        }
        if(!canceled){setFinds(found);setSearching(false)}
      })().catch(()=>{if(!canceled)setSearching(false)})
    },220)
    return ()=>{canceled=true;clearTimeout(timer)}
  },[query,session,sheet])

  const layoutAnchor=():Jump=>{
    const current=position.current,root=viewport.current
    // A page that fit in one screen had no scrolled extent. Expanding its font or
    // opening full screen from there must not reinterpret completion as the bottom.
    const fraction=isPdf&&!continuous&&root?(readingSize(root,false)>1?getFraction(root,false):0):current.fraction
    return {fraction,offset:current.textOffset}
  }
  const setFocusMode=(active:boolean)=>{
    jump.current=layoutAnchor()
    setImmersive(active);setReaderChrome(!active);update({immersed:active})
  }
  const toggleControls=()=>{
    if(!immersive){setFocusMode(true);return}
    setFraction(position.current.fraction)
    setReaderChrome(visible=>!visible)
    viewport.current?.focus({preventScroll:true})
  }
  const fullscreenAction=()=>setFocusMode(!immersive)
  const close=()=>{savePosition();onClose()}
  const hideSheet=()=>{setSheet(null);setEditItem(null)}
  useHardwareBackLayer(true,()=>{
    if(password){passwordReply.current?.(undefined);passwordReply.current=null;setPassword(null);return true}
    if(lookupReq){setLookupReq(null);return true}
    if(quoteCard){setQuoteCard(null);return true}
    if(sheet){hideSheet();return true}
    if(ttsOpen){setTtsOpen(false);return true}
    close();return true
  })
  const put=async(item:Annotation)=>{
    try{await booksRepository.putAnnotation(item);await updateMarks();setStatus(item.kind==='bookmark'?'书签已保存。':item.kind==='note'?'笔记已保存。':'划线已保存。')}
    catch(err){setStatus(progressMessage(err))}
  }
  const remove=async(id:string)=>{
    try{await booksRepository.removeAnnotation(id);await updateMarks();setStatus('标记已移除。')}
    catch(err){setStatus(progressMessage(err))}
  }
  const makeAnnotation=(kind:Annotation['kind'], explicit?:TextAnchor, color:MarkColor=noteColor):Annotation=>({
    id:crypto.randomUUID(),bookId:book.id,kind,createdAt:Date.now(),label:session?.title((explicit?notePosition.current:null)?.section??position.current.section)||title,
    place:{...((explicit?notePosition.current:null)??position.current)},...explicit,color,
  })
  const copyText=async(text:string)=>{
    const clean=text.trim()
    if(!clean)return
    try{
      await navigator.clipboard.writeText(clean)
      setStatus('已复制到剪贴板。')
    }catch{
      setStatus('暂时无法访问剪贴板。')
    }
  }
  const saveHighlight=(color:MarkColor=noteColor)=>{
    setNoteColor(color)
    if(selection)void put(makeAnnotation('highlight',selection,color))
    window.getSelection()?.removeAllRanges();setSelection(null)
  }
  const searchSelection=()=>{
    if(!selection)return
    const term=selection.quote.trim().slice(0,40)
    window.getSelection()?.removeAllRanges();setSelection(null)
    if(term){setFinds([]);setQuery(term);setSheet('search')}
  }
  const recolorMark=async(mark:Annotation,color:MarkColor)=>{
    const updated={...mark,color,updatedAt:Date.now()}
    setActiveMark(updated)
    await put(updated)
  }
  const openNote=(item?:Annotation)=>{
    setNote(item?.kind==='note'?item.label:'');setNoteColor(item?.color||'amber');setEditItem(item??null);setSheet('note')
  }
  const saveNote=()=>{
    const text=note.trim()
    if(!text)return
    const base=editItem??makeAnnotation('note',selection??undefined)
    void put({...base,kind:'note',label:text,color:noteColor,updatedAt:Date.now()});window.getSelection()?.removeAllRanges();setSelection(null);hideSheet()
  }
  const exportMarks=async()=>{
    const md=['# '+book.title+' · 读书摘录',book.author?'作者：'+book.author:'',...annotations.map(a=>
      '## '+(a.kind==='note'?'笔记':a.kind==='bookmark'?'书签':'划线')+' · '+(session?.title(a.place.section)||bookPositionLabel(book.format,a.place.section))+
      (a.quote?'\n\n> '+a.quote.replace(/\n/g,'\n> '):'')+(a.kind==='note'?'\n\n'+a.label:''))].filter(Boolean).join('\n\n')
    try{await exportMarkdownFile(md,book.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,150)+'-读书摘录.md','导出读书摘录');setStatus('读书摘录已导出。')}
    catch(err){setStatus(progressMessage(err))}
  }
  function pickChapter(section:number,anchor?:string,offset?:number){move(section,{fraction:0,anchor,offset});hideSheet()}
  const changePrefs=(patch:Partial<ReaderPreference>)=>{
    if (patch.surface || patch.customSurface || patch.brightness!==undefined || patch.keepAwake!==undefined || patch.motion || patch.tapTurn!==undefined || patch.tapZone || patch.volumeTurn!==undefined || patch.showFooter!==undefined) {
      update(patch)
      return
    }
    jump.current=layoutAnchor()
    if(patch.pdfMode||patch.pdfFlow){
      setZoomAnchor(null);setSelection(null);notePosition.current=null
      window.getSelection()?.removeAllRanges()
    }
    if(patch.pdfFlow==='continuous'||patch.flow==='scroll')setPdfRequest(null)
    update(patch)
  }
  const linkClick=(event:MouseEvent)=>{
    const target=event.target as HTMLElement
    const element=target.closest<HTMLAnchorElement>('[data-ebook-link]')
    if(element){
      event.preventDefault()
      const value=element.dataset.ebookLink??''
      const split=value.indexOf('#')
      const first=split<0?value:value.slice(0,split)
      const local=Number(element.closest<HTMLElement>('[data-book-section]')?.dataset.bookSection)
      move(first?Number(first):Number.isInteger(local)?local:index,{fraction:0,anchor:split>=0?value.slice(split+1):undefined})
      return
    }
    if(window.getSelection()?.toString())return
    const markEl=target.closest<HTMLElement>('mark[data-ebook-mark-id]')
    if(markEl?.dataset.ebookMarkId){
      const found=annotations.find(item=>item.id===markEl.dataset.ebookMarkId)
      if(found){
        event.stopPropagation()
        setActiveMark(current=>current?.id===found.id?null:found)
      }
    }
  }
  const setPdfScale=(level:number)=>{
    const next=boundPdfZoom(level)
    if(next===zoom)return
    jump.current=null
    setZoomAnchor(viewport.current?pdfZoomFocus(viewport.current):null)
    setZoom(next)
  }
  const fitPdf=(fit:'width'|'page')=>{
    if(fit===pdfFit&&zoom===1)return
    jump.current=null
    setZoomAnchor(viewport.current?pdfZoomFocus(viewport.current):null)
    setPdfFits(fits=>({...fits,[pdfFitKey]:fit}));setZoom(1)
  }
  const startPinch=(event:TouchEvent<HTMLDivElement>)=>{
    scrollAnim.current.cancel()
    if(event.touches.length===1){
      chainedTouch.current=false
      if(zoomAnchor&&!pinch.current)setZoomAnchor(null)
      if(paged){
        const root=event.currentTarget,point=event.touches[0]
        pagedTouch.current={x:point.clientX,y:point.clientY,scroll:root.scrollLeft,max:root.scrollWidth-root.clientWidth,at:performance.now()}
      }
      return
    }
    chainedTouch.current=true;pointer.current=null;pagedTouch.current=null
    if(!isPdf||event.touches.length!==2||pinch.current)return
    const [a,b]=Array.from(event.touches)
    pinch.current=beginPdfPinch(event.currentTarget,a,b,zoom)
  }
  const endPinch=(commit:boolean)=>{
    const current=pinch.current
    if(!current)return
    pinch.current=null
    const result=current.finish()
    if(!commit){current.clear();return}
    // Release preview and install final layout in one paint, while reusing the old pixels.
    flushSync(()=>{
      current.clear();jump.current=null;setZoomAnchor(result.anchor);setZoom(result.zoom)
    })
  }
  const finishPagedGesture=(event:TouchEvent<HTMLDivElement>)=>{
    const from=pagedTouch.current, end=event.changedTouches[0]
    pagedTouch.current=null
    if(!from||!end||event.touches.length||selection||window.getSelection()?.toString()||loading)return
    const dx=end.clientX-from.x,dy=end.clientY-from.y,dt=Math.max(16,performance.now()-from.at)
    const vx=Math.abs(dx)/dt
    const root=event.currentTarget
    const smooth=prefs.motion==='smooth'
    const isTurn=(Math.abs(dx)>=42||(Math.abs(dx)>=22&&vx>=0.34))&&Math.abs(dx)>Math.abs(dy)*1.4
    if(!isTurn){
      const snapped=Math.min(from.max,Math.max(0,Math.round(root.scrollLeft/root.clientWidth)*root.clientWidth))
      if(Math.abs(root.scrollLeft-snapped)>2)scrollAnim.current.to(root,'left',snapped,smooth,155)
      return
    }
    if((dx<0 && from.scroll>=from.max-4)||(dx>0 && from.scroll<=4)){step(dx<0?1:-1,true);return}
    const target=Math.min(from.max,Math.max(0,(Math.round(from.scroll/root.clientWidth)+(dx<0?1:-1))*root.clientWidth))
    scrollAnim.current.to(root,'left',target,smooth,195)
  }
  const dismissPassword=(value?:string)=>{passwordReply.current?.(value);passwordReply.current=null;setPassword(null)}
  const customBg=normalizeHexColor(prefs.customSurface)
  const customDark=isDarkHexColor(customBg)
  const variables={
    '--bk-size':prefs.size+'px','--bk-line':prefs.lineHeight,'--bk-para-gap':prefs.paragraphSpacing+'em','--bk-inset':prefs.margin+'px','--bk-dim':1-prefs.brightness/100,
    '--bk-column':Math.max(90,width-2*prefs.margin)+'px','--bk-pages-height':Math.max(100,height-36)+'px',
    ...(customFontFamily?{'--bk-custom-font':`"${customFontFamily}"`}:{}),
    ...(prefs.surface==='custom'?{
      '--bk-custom-bg':customBg,
      '--bk-custom-fg':customDark?'#ddd7cc':'#211d18',
      '--bk-custom-muted':customDark?'rgba(221, 215, 204, 0.66)':'rgba(33, 29, 24, 0.58)',
      '--bk-custom-rule':customDark?'rgba(221, 215, 204, 0.14)':'rgba(33, 29, 24, 0.12)',
    }:{}),
  } as CSSProperties
  const sheetTitle=sheet==='toc'?'目录与导航':sheet==='search'?'查找正文':sheet==='marks'?'书签和笔记':sheet==='style'?'阅读设置':editItem?'编辑笔记':'写笔记'
  const canStep=Boolean(session&&!error)
  const loadChapterText=useCallback(async(sec:number)=>(await session?.text(sec))??'',[session])
  const advanceTtsChapter=useCallback(()=>{
    if(!session||index>=session.count-1)return false
    move(index+1)
    return true
  },[index,move,session])
  return createPortal(<section className="bk-reader" style={variables} data-font={customFontFamily?'custom':prefs.font} data-body-surface={prefs.surface} aria-label={'阅读 '+book.title}
    data-motion={prefs.motion} data-chrome={readerChrome} data-immersive={immersive}
    data-text-indent={prefs.textIndent||undefined} data-text-align={prefs.textAlign}
    onKeyDown={event=>{
      if(event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||sheet||password)return
      if(['ArrowRight','PageDown','ArrowLeft','PageUp'].includes(event.key)){event.preventDefault();step(event.key==='ArrowRight'||event.key==='PageDown'?1:-1,isPdf&&event.key.startsWith('Arrow'))}
      if(event.key==='Escape'){event.preventDefault();close()}
      if(event.key.toLowerCase()==='f')fullscreenAction()
      if(event.key.toLowerCase()==='m')toggleControls()
    }}>
    {!readerChrome&&<ReadingStatus/>}
    {!readerChrome&&<button className="bk-show-controls bk-sr" onClick={toggleControls}>显示阅读菜单</button>}
    <header className="bk-reader-head" hidden={!readerChrome}>
      <button className="bk-icon" onClick={close} aria-label="返回书架"><ArrowLeft size={21}/></button>
      <div className="bk-reader-running"><h1 title={book.title}>{book.title}</h1><p>{book.author||book.format.toUpperCase()} <span aria-hidden>·</span> {isPdf?(pdfReflow?'文字阅读':'原版阅读'):title==='正文'?'静谧阅读':title}</p></div>
      <div className="bk-head-actions">
        <button className={'bk-icon '+(ttsOpen?'bk-on':'')} disabled={!canStep} aria-label={ttsOpen?'关闭听书':'本地听书'}
          aria-pressed={ttsOpen} onClick={()=>setTtsOpen(open=>!open)}><Headphones size={19}/></button>
        <button className={'bk-icon '+(bookmark?'bk-on':'')} disabled={!canStep} aria-label={bookmark?'移除当前书签':'添加当前书签'}
        aria-pressed={Boolean(bookmark)} onClick={()=>{if(bookmark)void remove(bookmark.id);else void put(makeAnnotation('bookmark'))}}><Bookmark size={20} fill={bookmark?'currentColor':'none'}/></button>
      <button className="bk-icon" onClick={fullscreenAction} aria-label={immersive?'退出全屏':'全屏阅读'}>{immersive?<Minimize size={19}/>:<Maximize size={19}/>}</button></div>
    </header>

    <div className="bk-reading-stage">
    <div ref={viewport} className={'bk-reading-viewport '+(paged?'bk-pages ':'')+(fixed?'bk-fixed ':'')+(continuous?'bk-continuous':'')} data-flow={continuous?'continuous':paged?'pages':'scroll'} data-pdf-pan={isPdf&&zoom>1} style={{'--bk-pdf-zoom':zoom,'--bk-pdf-viewport-height':height+'px','--bk-pdf-edge-rate':PDF_ZOOM_EDGE_RATE} as CSSProperties}
      onWheel={()=>{scrollAnim.current.cancel();if(zoomAnchor)setZoomAnchor(null)}} onScroll={scrollChanged} onClick={linkClick} tabIndex={0} aria-label="正文阅读区域"
      onTouchStart={startPinch} onTouchMove={e=>{if(e.touches.length===1&&zoomAnchor&&!pinch.current)setZoomAnchor(null)}} onTouchEnd={e=>{if(e.touches.length<2)endPinch(true);finishPagedGesture(e)}} onTouchCancel={()=>{endPinch(false);pagedTouch.current=null}}
      onPointerDown={e=>{
        scrollAnim.current.cancel()
        if(zoomAnchor&&!pinch.current)setZoomAnchor(null)
        if(activeMark&&!(e.target as Element).closest('mark[data-ebook-mark-id],.bk-selection'))setActiveMark(null)
        if(e.isPrimary && e.button===0){
          pointer.current={x:e.clientX,y:e.clientY,at:performance.now(),id:e.pointerId}
          if(e.pointerType==='mouse'&&isPdf&&zoom>1&&!((e.target as Element).closest('a,button,mark[data-ebook-mark-id]'))){
            const root=e.currentTarget
            mousePan.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:root.scrollLeft,top:root.scrollTop,moved:false}
            root.setPointerCapture?.(e.pointerId)
          }
        }
      }}
      onPointerMove={e=>{
        const pan=mousePan.current
        if(!pan||pan.id!==e.pointerId)return
        const dx=e.clientX-pan.x,dy=e.clientY-pan.y
        if(!pan.moved&&Math.hypot(dx,dy)>4)pan.moved=true
        if(pan.moved){
          e.preventDefault()
          e.currentTarget.scrollLeft=pan.left-dx
          e.currentTarget.scrollTop=pan.top-dy
        }
      }}
      onPointerUp={e=>{
        const pan=mousePan.current
        if(pan&&pan.id===e.pointerId){
          mousePan.current=null
          e.currentTarget.releasePointerCapture?.(e.pointerId)
          if(pan.moved){pointer.current=null;return}
        }
        const from=pointer.current
        if(!from||from.id!==e.pointerId)return
        pointer.current=null
        const rect=e.currentTarget.getBoundingClientRect()
        const intent=readingGesture(from,{x:e.clientX,y:e.clientY},(e.clientX-rect.left)/rect.width,{
          canSwipe:e.pointerType==='touch'&&isPdf&&!continuous&&(!fixed||zoom===1),
          tapTurn:(paged||isPdf&&!continuous&&(!fixed||zoom===1))||prefs.tapTurn,held:performance.now()-from.at>420,
          oneHand:prefs.tapZone==='onehand',
          blocked:Boolean(selection||activeMark||window.getSelection()?.toString()||((e.target as Element).closest('a,button,mark[data-ebook-mark-id]'))||(e.pointerType==='touch'&&chainedTouch.current)),
        })
        if(intent==='controls')toggleControls()
        if(intent==='previous'||intent==='next')step(intent==='next'?1:-1,isPdf&&!continuous)
      }} onPointerCancel={()=>{pointer.current=null;mousePan.current=null}}>
      {continuous&&session?<PdfStream session={session} viewport={viewport} width={width} height={height} start={position.current}
        request={pdfRequest} marks={annotations} hit={selectedHit} mode={prefs.pdfMode} zoom={zoom} fitPage={pdfFit==='page'} onPlace={onContinuousPlace} zoomAnchor={zoomAnchor} translation={translation.view}
        active={index} opening={loading} onPresented={onStreamPresented} chineseVariant={prefs.chineseVariant}/>
      :isPdf?<>{fixed&&session&&<div className="bk-pdf" data-ready={pdfPresentation?.kind==='raster'} hidden={Boolean(displayedPdfText)}>
        <canvas ref={canvas} role="img" aria-label={presentedTitle}/><div className="textLayer" ref={textLayer}/>
      </div>}
      {displayedPdfText&&<BookProse key={displayedPdfText.index} html={displayedPdfText.html} root={prose} section={displayedPdfText.index} translation={translation.view} chineseVariant={prefs.chineseVariant} pdf/>}</>
        : chapter&&<BookProse key={index} html={chapter.html} root={prose} section={index} translation={translation.view} chineseVariant={prefs.chineseVariant}/>}
      {error&&<div className={'bk-reading-error '+(isPdf&&pdfPresentation?'bk-pdf-turn-error':'')}><BookOpenText size={27}/><h2>暂时无法阅读</h2><p>{error}</p><button className="bk-btn" onClick={()=>{if(isPdf&&session&&!continuous)setPdfRasterRetry(r=>r+1);else setRetry(r=>r+1)}}>重试</button></div>}
    </div>
    {loading&&!holdingPdf&&!password&&<FolioReaderLoading title={book.title} format={book.format} className="bk-loading"/>}
    {holdingPdf&&presentedIndex!==index&&<FolioPagePending key={index} placement="turn"/>}
    <div className="bk-reader-dim" aria-hidden />
    </div>
    {!readerChrome&&prefs.showFooter&&count>0&&!ttsOpen&&<div className="bk-reading-footer-cue" aria-hidden="true">
      <span>{presentedTitle}</span>
      <span>{presentedIndex+1}/{count} · {progress}%</span>
    </div>}
    {ttsOpen&&session&&<BookTtsBar bookId={book.id} bookTitle={book.title} sectionIndex={index} chapterTitle={presentedTitle}
      readAloudPrefs={readAloudPrefs} aiPrefs={translationPrefs.ai} onReadAloudPrefsChange={onReadAloudPrefsChange}
      onReadAloudSettings={onReadAloudSettings?()=>{savePosition();onReadAloudSettings()}:undefined}
      loadChapterText={loadChapterText} onNextChapter={advanceTtsChapter} onClose={()=>setTtsOpen(false)}/>}
    {selection&&!sheet&&<div className="bk-selection" role="toolbar" aria-label="选中文本">
      <div className="bk-selection-head">
        <button type="button" className="bk-selection-primary" onPointerDown={e=>e.preventDefault()} onClick={()=>saveHighlight()}><Highlighter size={15}/>划线</button>
        <div className="bk-selection-dots" role="group" aria-label="划线颜色">
          {(['amber','jade','peach'] as const).map(color=><button key={color} type="button" className="bk-selection-dot"
            data-mark-color={color} aria-label={colorNames[color]+'划线'} onPointerDown={e=>e.preventDefault()} onClick={()=>saveHighlight(color)}/>)}
        </div>
        <button type="button" className="bk-selection-close" onClick={()=>{setSelection(null);window.getSelection()?.removeAllRanges()}} aria-label="取消选中"><X size={15}/></button>
      </div>
      <div className="bk-selection-grid">
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>{void copyText(selection.quote);window.getSelection()?.removeAllRanges();setSelection(null)}}><Copy size={17}/><span>复制</span></button>
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>openNote()}><StickyNote size={17}/><span>笔记</span></button>
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>{const text=selection.quote;window.getSelection()?.removeAllRanges();setSelection(null);setLookupReq({mode:'translate',text})}}><Languages size={17}/><span>翻译</span></button>
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>{const text=selection.quote;window.getSelection()?.removeAllRanges();setSelection(null);setLookupReq({mode:'wiki',text})}}><BookOpen size={17}/><span>百科</span></button>
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>{const quote=selection.quote;window.getSelection()?.removeAllRanges();setSelection(null);setQuoteCard({quote,bookTitle:book.title,author:book.author})}}><Share2 size={17}/><span>书摘</span></button>
        <button type="button" onPointerDown={e=>e.preventDefault()} onClick={searchSelection}><Search size={17}/><span>查找</span></button>
      </div>
    </div>}
    {activeMark&&!selection&&!sheet&&<div className="bk-selection bk-mark-bar" role="toolbar" aria-label="编辑划线标记">
      <div className="bk-selection-head">
        <span className="bk-selection-label">换色</span>
        <div className="bk-selection-dots" role="group" aria-label="更换标记颜色">
          {(['amber','jade','peach'] as const).map(color=><button key={color} type="button" className="bk-selection-dot"
            data-mark-color={color} aria-pressed={(activeMark.color||'amber')===color} aria-label={'改为'+colorNames[color]}
            onClick={()=>void recolorMark(activeMark,color)}/>)}
        </div>
        <button type="button" className="bk-selection-close" onClick={()=>setActiveMark(null)} aria-label="关闭标记菜单"><X size={15}/></button>
      </div>
      <div className="bk-selection-grid bk-selection-grid-4">
        <button type="button" onClick={()=>{const m=activeMark;setActiveMark(null);openNote(m)}}><StickyNote size={17}/><span>笔记</span></button>
        {activeMark.quote&&<button type="button" onClick={()=>{void copyText(activeMark.quote!);setActiveMark(null)}}><Copy size={17}/><span>复制</span></button>}
        {activeMark.quote&&<button type="button" onClick={()=>{const m=activeMark;setActiveMark(null);setQuoteCard({quote:m.quote!,note:m.kind==='note'?m.label:undefined,bookTitle:book.title,author:book.author})}}><Share2 size={17}/><span>书摘</span></button>}
        <button type="button" onClick={()=>{const id=activeMark.id;setActiveMark(null);void remove(id)}}><Trash2 size={17}/><span>删除</span></button>
      </div>
    </div>}
    <footer className="bk-reader-foot" hidden={!readerChrome}>
      <div className="bk-page-controls">
        <button className="bk-icon" aria-label="向前翻页" disabled={!canStep} onClick={()=>step(-1,isPdf)}><ChevronLeft size={22}/></button>
        <label><span className="bk-reader-page" title={presentedTitle}>{count?presentedIndex+1+' / '+count:'—'}</span>
          <input type="range" aria-label="跳转阅读进度" min="0" max={Math.max(count*100-1,1)} value={Math.min(Math.max(count*100-1,1),index*100+Math.floor(fraction*99))} disabled={!canStep}
            style={{'--bk-meter':(Math.min(Math.max(count*100-1,1),index*100+Math.floor(fraction*99))/Math.max(count*100-1,1)*100)+'%'} as CSSProperties}
            onChange={e=>{
              const next=Number(e.target.value);move(Math.floor(next/100),{fraction:isPdf&&!continuous?0:(next%100)/99})
            }}/><output>{progress}%</output></label>
        <button className="bk-icon" aria-label="向后翻页" disabled={!canStep} onClick={()=>step(1,isPdf)}><ChevronRight size={22}/></button>
      </div>
      <nav className="bk-reader-tools" aria-label="阅读工具">
        <button onClick={()=>setSheet('toc')}><ListTree size={19}/>目录</button>
        <button onClick={()=>setSheet('search')}><Search size={19}/>查找</button>
        <button onClick={()=>setSheet('marks')}><Bookmark size={19}/>标记{annotations.length>0&&<small>{annotations.length}</small>}</button>
        <button className="bk-reader-translate" aria-label="沉浸式翻译" aria-pressed={translation.view.mode!=='original'}
          data-state={translation.current?.status} disabled={!canStep} onClick={()=>setSheet('translation')}>
          <Languages size={19}/>译读
        </button>
        <button onClick={()=>setSheet('style')}><Settings2 size={18}/>版式</button>
      </nav>
    </footer>
    <BookReaderNotice message={status} onClear={setStatus}/>
    {lookupReq&&!password&&<BookLookupSheet request={lookupReq} translationPrefs={translationPrefs} onClose={()=>setLookupReq(null)}
      onCopy={text=>{void copyText(text)}} onSettings={()=>{savePosition();setLookupReq(null);onTranslationSettings()}}/>}
    {quoteCard&&!password&&<QuoteCardSheet payload={quoteCard} initialSurface={prefs.surface} onClose={()=>setQuoteCard(null)}/>}
    {password&&<BookPanel title={password.wrong?'密码不正确':'PDF 需要密码'} leading={<LockKeyhole size={19}/>} onClose={()=>dismissPassword()}>
      <form className="bk-form" onSubmit={e=>{e.preventDefault();dismissPassword(password.value)}}>
        <label>文件密码<input className="bk-field" data-field-focus="border" type="password" autoFocus autoComplete="off" value={password.value} onChange={e=>setPassword({...password,value:e.target.value})}/></label>
        <button className="bk-btn bk-primary" type="submit">打开 PDF</button>
      </form>
    </BookPanel>}
    {sheet==='translation'&&!password&&<BookTranslationPanel control={translation} prefs={translationPrefs} fixed={translationFixed}
      title={session?.title(index)??title} onClose={hideSheet} onSettings={()=>{savePosition();hideSheet();onTranslationSettings()}}/>}
    {sheet&&sheet!=='translation'&&!password&&<BookPanel title={sheetTitle} onClose={hideSheet}
      className={sheet==='style'?'bk-reader-tools-panel bk-appearance-panel':sheet==='toc'?'bk-reader-tools-panel bk-contents-panel':'bk-reader-tools-panel'}
      leading={sheet==='style'?<Settings2 size={20}/>:sheet==='toc'?<ListTree size={20}/>:sheet==='search'?<Search size={19}/>:sheet==='marks'?<Bookmark size={19}/>:<StickyNote size={19}/>}
      detail={sheet==='toc'&&count?(index+1)+' / '+count+(isPdf?' 页':' 节'):sheet==='marks'&&annotations.length?annotations.length+' 条标记':sheet==='search'&&query.trim()&&!searching?finds.length+' 个匹配':undefined}>
      {sheet==='toc'&&<ReaderContents entries={session?.toc??[]} current={index} count={count} pdf={isPdf} onJump={pickChapter}/>}
      {sheet==='search'&&<>
        <BookSearchField label="查找正文" autoFocus placeholder="输入文字或词组" value={query} onChange={value=>{setFinds([]);setQuery(value)}}/>
        <p className="bk-muted" role="status">{searching?'在全书查找 · '+Math.round(searchProgress*100)+'%':query.trim()?finds.length+' 个匹配'+(finds.length>=120?'（显示前 120 个）':''):'检索全书文本层。'}</p>
        {finds.map((hit,i)=><button className="bk-list-row bk-result" key={i} onClick={()=>{setSelectedHit(hit);pickChapter(hit.section,undefined,hit.start)}}>
          <small>{session?.title(hit.section)}</small><span>{hit.snippet}</span>
        </button>)}
      </>}
      {sheet==='marks'&&<>
        <div className="bk-form-actions"><button className="bk-btn" onClick={()=>openNote()}><StickyNote size={16}/>新笔记</button><button className="bk-btn" disabled={!annotations.length} onClick={()=>void exportMarks()}>导出摘录</button></div>
        {annotations.length===0&&<p className="bk-muted">可添加书签，或选中文字进行划线和摘录。</p>}
        {[...annotations].sort((a,b)=>a.place.section-b.place.section||a.createdAt-b.createdAt).map(a=><div className="bk-annotation" key={a.id}>
          <button className="bk-list-row bk-result" onClick={()=>{setSelectedHit(null);move(a.place.section,{fraction:a.place.fraction,offset:a.from});hideSheet()}}>
            <small>{a.kind==='bookmark'?'书签':a.kind==='note'?'笔记':'划线'} · {session?.title(a.place.section)}</small>
            {(!isPdf||a.kind==='note')&&<span>{a.label}</span>}{a.quote&&<p>{a.quote}</p>}
          </button>
          {a.kind!=='bookmark'&&<button onClick={()=>openNote(a)} className="bk-icon" aria-label="编辑标记"><StickyNote size={16}/></button>}
          <button onClick={()=>void remove(a.id)} className="bk-icon" aria-label="删除标记"><Trash2 size={16}/></button>
        </div>)}
      </>}
      {sheet==='note'&&<div className="bk-form">
        {(editItem?.quote||selection?.quote)&&<blockquote>{editItem?.quote||selection?.quote}</blockquote>}
        <label>笔记<textarea className="bk-field" data-field-focus="border" autoFocus rows={4} maxLength={2500} value={note} onChange={e=>setNote(e.target.value)} placeholder="记下此刻的想法…"/></label>
        <div className="bk-form-actions">{Object.entries(colorNames).map(([key,label])=><button key={key} aria-pressed={key===noteColor} data-mark-color={key}
          className={'bk-btn bk-color '+(key===noteColor?'bk-on':'')} onClick={()=>setNoteColor(key as MarkColor)}>{label}</button>)}
        </div>
        <button className="bk-btn bk-primary" disabled={!note.trim()} onClick={saveNote}>保存笔记</button>
      </div>}
      {sheet==='style'&&<ReaderAppearance prefs={prefs} change={changePrefs} update={update} pdf={isPdf} fixed={fixed}
        paged={paged} continuous={continuous} fit={pdfFit} zoom={zoom} onFit={fitPdf} onZoom={setPdfScale}
        pdfHint={prefs.pdfMode==='original'?'保留原稿版面与颜色，双指缩放。':
          '文字页可随版式重排，图像与复杂排版保留原版。'}/>}
    </BookPanel>}
  </section>,document.body)
}
