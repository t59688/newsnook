import assert from 'node:assert/strict'
import React, {act, useState} from 'react'
import {parseHTML} from 'linkedom'
import {useDrawerSwipe} from '../src/hooks/useDrawerSwipe'
const {window}=parseHTML('<html><body><main></main><aside></aside><div id="bg"></div></body></html>')
const doc=window.document
Object.assign(globalThis,{window,document:doc,Element:window.Element,Node:window.Node,React,IS_REACT_ACT_ENVIRONMENT:true,
  DOMMatrixReadOnly: class {m41=-80},})
Object.assign(window,{innerHeight:800,innerWidth:390,getComputedStyle:()=>({ transform:'matrix(1,0,0,1,-80,0)'})})
const panel=doc.querySelector('aside')!
Object.defineProperty(panel,'clientWidth',{value:320})
const panelRef={current:panel},backdropRef={current:doc.querySelector('#bg') as HTMLElement}
const dragEvents:boolean[]=[]
const {createRoot}=await import('react-dom/client')
function Shell({active}:{active:boolean}) {
 const [open,setOpen]=useState(false)
 useDrawerSwipe({open,edgeEnabled:active,panelRef,backdropRef,reduced:false,onOpen:()=>setOpen(true),onClose:()=>setOpen(false),onDragChange:b=>dragEvents.push(b)})
 return null
}
const root=createRoot(doc.querySelector('main')!)
async function fire(type:string,x:number,y:number){
 const target=doc.body;const touch={identifier:1,clientX:x,clientY:y}
 const list=(items:typeof touch[])=>Object.assign(items,{item:(i:number)=>items[i]})
 const e=new window.Event(type,{bubbles:true,cancelable:true})
 Object.assign(e,{changedTouches:list([touch]),touches:list(type==='touchend'?[]:[touch])})
 await act(async()=> { (type==='touchend'?window:target).dispatchEvent(e) });return e.defaultPrevented
}
await act(async()=>root.render(<Shell active/>))
await fire('touchstart',2,120);assert.deepEqual(dragEvents,[])
assert.equal(await fire('touchmove',100,122),true);assert.deepEqual(dragEvents,[true])
await fire('touchend',244,122)
await act(async()=>{const e=new window.Event('transitionend');Object.assign(e,{propertyName:'transform'});panel.dispatchEvent(e)})
assert.match(panel.style.transform,/translate3d\(0px/, 'old effect must leave committed transform until mounted open drawer paints')
await act(async()=>root.render(<Shell key="route" active/>))
await fire('touchstart',2,120);await fire('touchmove',80,120)
await act(async()=>root.render(<Shell key="route" active={false}/>))
assert.equal(panel.style.transform,'','foreground route change releases all stale drag styles')
assert.equal(await fire('touchmove',130,120),false)
await fire('touchstart',2,120);assert.equal(await fire('touchmove',100,122),false)
await act(async()=>root.unmount())
console.log('Drawer: touch slop, first open frame handoff, foreground-route interruption passed')
