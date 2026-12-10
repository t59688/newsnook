import assert from 'node:assert/strict'
import React, {act} from 'react'
import {parseHTML} from 'linkedom'
import {useNativeBackSubscription} from '../src/hooks/useNativeBackSubscription'
const {window}=parseHTML('<html><body><main></main></body></html>')
Object.assign(globalThis,{window,document:window.document,React,IS_REACT_ACT_ENVIRONMENT:true})
const {createRoot}=await import('react-dom/client')
const callbacks: Array<()=>void>=[]
const resolvers: Array<(h:{remove:()=>Promise<void>})=>void>=[]
let removals=0
const attach=(fn:()=>void)=>{ callbacks.push(fn); return new Promise<{remove:()=>Promise<void>}>(r=>resolvers.push(r)) }
const visited: number[]=[]
function Harness({route}:{route:number}) { useNativeBackSubscription(attach,()=>visited.push(route));return null }
const root=createRoot(document.querySelector('main')!)
for(let i=0;i<20;i++) await act(async()=>root.render(<Harness route={i}/>))
assert.equal(callbacks.length,1,'one native bridge registration for 20 route commits')
callbacks[0]();assert.deepEqual(visited,[19],'latest committed route receives back')
await act(async()=>root.unmount())
callbacks[0]();assert.deepEqual(visited,[19],'disposed callback cannot navigate, even before native handle resolves')
resolvers[0]({remove:async()=>{removals++}});await Promise.resolve()
assert.equal(removals,1)
console.log('Native back: 20 route commits, 1 registration, 1 cleanup, 0 stale dispatches')
