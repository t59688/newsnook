import { PDF_ZOOM_EDGE_RATE, zoomPreviewOrigin, zoomScrollTarget, type PdfBox, type PdfZoomAnchor } from './pdfZoomGeometry'

const readyPane='.bk-pdf[data-ready="true"][data-geometry]:not([hidden]):not([data-background="true"])'
const paneFor=(root:HTMLElement,section:number)=>root.querySelector<HTMLElement>(
  root.dataset.flow==='continuous'?'[data-pdf-section="'+section+'"] '+readyPane:readyPane,
)
function relativeBox(node:HTMLElement,root:DOMRect):PdfBox{
  const r=node.getBoundingClientRect()
  return {left:r.left-root.left,top:r.top-root.top,width:r.width,height:r.height}
}
function capture(root:HTMLElement,clientX:number,clientY:number,maxDistance=46){
  const bounds=root.getBoundingClientRect(),x=clientX-bounds.left,y=clientY-bounds.top
  const visible=Array.from(root.querySelectorAll<HTMLElement>(readyPane))
    .map(pane=>({pane,box:relativeBox(pane,bounds)}))
    .filter(({box:b})=>b.width>1&&b.height>1&&b.top+b.height>0&&b.top<root.clientHeight)
  const distance=({box:b}:{box:PdfBox})=>Math.hypot(Math.max(b.left-x,0,x-b.left-b.width),Math.max(b.top-y,0,y-b.top-b.height))
  const match=visible.reduce<(typeof visible)[number]|undefined>((best,value)=>!best||distance(value)<distance(best)?value:best,undefined)
  if(!match||distance(match)>maxDistance)return null
  const section=Number(match.pane.closest<HTMLElement>('[data-pdf-section]')?.dataset.pdfSection??
    Number(match.pane.querySelector('canvas')?.dataset.presentedPage)-1)
  if(!Number.isInteger(section))return null
  const {left,top,width,height}=match.box
  return {...match,bounds,anchor:{section,u:(x-left)/width,v:(y-top)/height,x,y}}
}

export function pdfZoomFocus(root:HTMLElement){
  const r=root.getBoundingClientRect()
  return capture(root,r.left+r.width/2,r.top+r.height/2,Infinity)?.anchor??null
}

/** Apply native scroll synchronously before the resized page can be painted. */
export function alignPdfZoom(root:HTMLElement,anchor:PdfZoomAnchor){
  const pane=paneFor(root,anchor.section)
  if(!pane)return false
  const goal=zoomScrollTarget(anchor,relativeBox(pane,root.getBoundingClientRect()),{
    x:root.scrollLeft,y:root.scrollTop,width:Math.max(0,root.scrollWidth-root.clientWidth),
    height:Math.max(0,root.scrollHeight-root.clientHeight),
  })
  if(Math.abs(goal.x-root.scrollLeft)>.5)root.scrollLeft=goal.x
  if(Math.abs(goal.y-root.scrollTop)>.5)root.scrollTop=goal.y
  return true
}

type Point={clientX:number;clientY:number}
function pair(a:Point,b:Point){
  return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,gap:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))}
}

/** Two-finger preview owns only the current mounted pages, never the virtual document. */
export function beginPdfPinch(root:HTMLDivElement,a:Point,b:Point,zoom:number){
  const initial=pair(a,b),hit=capture(root,initial.x,initial.y)
  if(!hit)return null
  const continuous=root.dataset.flow==='continuous'
  const nodes=continuous?Array.from(root.querySelectorAll<HTMLElement>('.bk-stream-page')):[hit.pane]
  const targets=nodes.map(node=>({node,box:relativeBox(node,hit.bounds)}))
  const oldMargin=Number.parseFloat(getComputedStyle(hit.pane).marginTop)||0
  const origin=hit.box.top+root.scrollTop-oldMargin
  const immerse=root.closest<HTMLElement>('.bk-reader')?.dataset.immersive==='true'
  const available={width:root.clientWidth,height:root.clientHeight}
  const startScroll={x:root.scrollLeft,y:root.scrollTop}
  // A one-pixel out-of-flow edge keeps the unscaled extent stable through pinch-out.
  // Otherwise WebView can clamp scrollLeft repeatedly as transformed rows shrink.
  const edge=document.createElement('span')
  edge.setAttribute('aria-hidden','true')
  edge.style.cssText='position:absolute;visibility:hidden;pointer-events:none;width:1px;height:1px;left:'+
    Math.max(0,root.scrollWidth-1)+'px;top:'+Math.max(0,root.scrollHeight-1)+'px'
  root.append(edge)
  let next=zoom,anchor=hit.anchor,frame=0,scrollX=0,scrollY=0
  const paint=()=>{
    frame=0
    const ratio=next/zoom,w=hit.box.width*ratio,h=hit.box.height*ratio
    const center=Math.max(0,(available.width-w)/2)
    const padding=next>1?Math.min(available.height-Math.min(56,h*.25),Math.max(0,available.height-h)+available.height*PDF_ZOOM_EDGE_RATE):0
    const naturalTop=origin+(next>1?padding:(immerse?0:9))
    const marginBottom=next>1?padding:9
    const yMax=Math.max(0,naturalTop+h+marginBottom-available.height)
    const requested=zoomPreviewOrigin(anchor,w,h,{
      left:center-Math.max(0,w-available.width),right:center,
      top:continuous?-Infinity:naturalTop-yMax,bottom:continuous?Infinity:naturalTop,
    })
    const offsetX=requested.x-hit.box.left*ratio,offsetY=requested.y-hit.box.top*ratio
    for(const {node,box} of targets){
      const x=box.left*(ratio-1)+offsetX+scrollX,y=box.top*(ratio-1)+offsetY+scrollY
      node.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+ratio+')'
    }
  }
  const queuePaint=()=>{if(!frame)frame=requestAnimationFrame(paint)}
  const compensateScroll=()=>{
    // Scaling transformed children can clamp the old scroll extent before the layout handoff.
    scrollX=root.scrollLeft-startScroll.x;scrollY=root.scrollTop-startScroll.y
    queuePaint()
  }
  const move=(event:TouchEvent)=>{
    if(event.touches.length!==2)return
    if(event.cancelable)event.preventDefault()
    const latest=pair(event.touches[0],event.touches[1])
    next=Math.min(4,Math.max(1,zoom*latest.gap/initial.gap))
    anchor={...hit.anchor,x:latest.x-hit.bounds.left,y:latest.y-hit.bounds.top}
    queuePaint()
  }
  for(const {node} of targets){node.style.transformOrigin='0 0';node.style.willChange='transform'}
  root.dataset.pdfTouchZoom='true'
  root.addEventListener('touchmove',move,{passive:false})
  root.addEventListener('scroll',compensateScroll,{passive:true})
  const detach=()=>{
    root.removeEventListener('touchmove',move);root.removeEventListener('scroll',compensateScroll)
    cancelAnimationFrame(frame)
  }
  return {
    finish(){
      detach()
      return {zoom:next,anchor}
    },
    clear(){
      detach();edge.remove();delete root.dataset.pdfTouchZoom
      for(const {node} of targets){
        node.style.removeProperty('transform');node.style.removeProperty('transform-origin');node.style.removeProperty('will-change')
      }
    },
  }
}
export type PdfPinch=NonNullable<ReturnType<typeof beginPdfPinch>>
