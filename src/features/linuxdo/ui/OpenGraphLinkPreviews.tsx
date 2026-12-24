import { createContext, useContext, useEffect, useLayoutEffect, useState, type PropsWithChildren, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Image as ImageIcon, Loader2 } from 'lucide-react'
import { openContentLink } from '../../browser/browserOpen'
import { useArticleImageLoading } from '../../../hooks/useArticleImages'
import { openGraphCache, openGraphImageCache, type OpenGraphPreview } from '../content/openGraph'
import type { LinkPreviewSlot } from '../content/linkPreviewSlots'

type PreviewReader = {
  page(url:string,signal:AbortSignal):Promise<OpenGraphPreview|undefined>
  image(url:string,signal:AbortSignal):Promise<string|undefined>
}
const PreviewContext=createContext<PreviewReader>({
  page:(url,signal)=>openGraphCache.read(url,signal),
  image:(url,signal)=>openGraphImageCache.read(url,signal),
})
/** Dependency injection is used by deterministic offline acceptance. */
export function OpenGraphPreviewProvider({reader,children}:PropsWithChildren<{reader:PreviewReader}>){
  return <PreviewContext.Provider value={reader}>{children}</PreviewContext.Provider>
}

type SlotMount={entry:LinkPreviewSlot;anchor:HTMLElement;container:HTMLElement}

function OpenGraphCard({preview,href}:{preview:OpenGraphPreview;href:string}){
  const reader=useContext(PreviewContext)
  const mode=useArticleImageLoading()
  const [requested,setRequested]=useState(false)
  const [image,setImage]=useState<{url:string;value?:string;failed:boolean;width?:number;height?:number}|null>(null)
  const [loading,setLoading]=useState(false)
  useEffect(()=>{
    if(!preview.image||mode==='none'||(mode==='tap'&&!requested))return
    const url=preview.image
    const controller=new AbortController()
    setLoading(true)
    void reader.image(url,controller.signal).then(value=>{
      if(!controller.signal.aborted){setImage({url,value,failed:!value});setLoading(false)}
    },()=>{if(!controller.signal.aborted){setImage({url,failed:true});setLoading(false)}})
    return()=>controller.abort()
  },[preview.image,reader,mode,requested])
  const displayImage=mode!=='none'&&image?.url===preview.image?image:undefined
  const site=preview.siteName&&preview.siteName.toLowerCase()!==preview.host.toLowerCase()?`${preview.siteName} · ${preview.host}`:preview.host
  const canShowThumbnail=Boolean(preview.image&&mode!=='none'&&!displayImage?.failed)
  // Not every publisher includes OG dimensions (GitHub is one example).
  // Promote the actual landscape share image after decode rather than cropping
  // a text-heavy banner into a tiny thumbnail.
  const width=displayImage?.width??preview.imageWidth
  const height=displayImage?.height??preview.imageHeight
  const landscape=Boolean(canShowThumbnail && width && height && width>=320 && width/height>=1.5)
  return <span className="linuxdo-og-card" data-linuxdo-role="onebox" data-linuxdo-onebox-kind="external" data-linuxdo-onebox-layout="compact" data-linuxdo-og-format={landscape?'landscape':'compact'}
    onClick={event=>{
      if((event.target as Element).closest('button'))return
      event.preventDefault();event.stopPropagation();openContentLink(href,{returnToReader:true})
    }}>
    <a data-linuxdo-role="onebox-card" href={href} title={preview.title}>
      <span data-linuxdo-role="onebox-source"><span data-linuxdo-role="onebox-source-text">{site}</span></span>
      <span data-linuxdo-role="onebox-title">{preview.title}</span>
      {preview.description&&preview.description!==preview.title&&<span data-linuxdo-role="onebox-description">{preview.description}</span>}
    </a>
    {canShowThumbnail&&<span data-linuxdo-role="onebox-thumbnail">
      {displayImage?.value?<img src={displayImage.value} data-linuxdo-role="onebox-image" alt="" decoding="async" onLoad={event=>{
        const {naturalWidth:width,naturalHeight:height}=event.currentTarget
        if(width>0&&height>0)setImage(current=>current&&current.url===preview.image&&(current.width!==width||current.height!==height)?{...current,width,height}:current)
      }} onError={()=>setImage({url:preview.image!,failed:true})}/>:
        mode==='tap'&&!requested?<button type="button" className="linuxdo-og-cover-load" aria-label="加载链接封面" onClick={event=>{event.stopPropagation();setRequested(true)}}><ImageIcon size={16}/><span>加载封面</span></button>:
          <span className="linuxdo-og-cover-placeholder" aria-label="加载链接封面"><Loader2 size={17} className={loading?'animate-spin':''}/></span>}
    </span>}
  </span>
}
function VisibleOpenGraphSlot({mount}:{mount:SlotMount}){
  const {entry,anchor}=mount
  const reader=useContext(PreviewContext)
  const [value,setValue]=useState<OpenGraphPreview|undefined>()
  useEffect(()=>{
    let request:AbortController|undefined
    let completed=false
    let alive=true
    const load=()=>{
      if(completed||request)return
      const controller=new AbortController();request=controller
      void reader.page(entry.requestUrl,controller.signal).then(preview=>{
        if(!alive||controller.signal.aborted)return
        completed=true;request=undefined;setValue(preview)
      },()=>{if(alive&&!controller.signal.aborted){completed=true;request=undefined}})
    }
    const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(items=>{
      if(items.some(item=>item.isIntersecting))load()
      else if(request){request.abort();request=undefined}
    },{rootMargin:'180px 0px'})
    if(observer)observer.observe(anchor)
    else load()
    return()=>{alive=false;observer?.disconnect();request?.abort()}
  },[anchor,entry.requestUrl,reader])
  return value?<OpenGraphCard preview={value} href={entry.href}/>:null
}

/** Portals target only the placeholders inside the stable cooked HTML. */
export function OpenGraphLinkPreviews({rootRef,html,links}:{rootRef:RefObject<HTMLElement|null>;html:string;links:LinkPreviewSlot[]}){
  const [mounts,setMounts]=useState<SlotMount[]>([])
  useLayoutEffect(()=>{
    const root=rootRef.current
    if(!root||!links.length){setMounts([]);return}
    const next=links.flatMap(entry=>{
      const anchor=root.querySelector<HTMLElement>(`[data-linuxdo-preview-anchor="${entry.id}"]`)
      const container=root.querySelector<HTMLElement>(`[data-linuxdo-preview-slot="${entry.id}"]`)
      return anchor&&container?[{entry,anchor,container}]:[]
    })
    setMounts(next)
  },[rootRef,html,links])
  return <>{mounts.map(mount=>createPortal(<VisibleOpenGraphSlot key={mount.entry.requestUrl} mount={mount}/>,mount.container,mount.entry.id))}</>
}
