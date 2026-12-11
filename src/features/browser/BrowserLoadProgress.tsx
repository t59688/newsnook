import {useSyncExternalStore} from 'react'
import type {BrowserState} from './nativeBrowser'

// One session, one tiny subscriber. Loading ticks never invalidate the tab roster or the workspace.
type Tick = {tabId:number; documentId:string; progress:number}
export function createLoadMeter() {
  let value:Tick|null=null
  const listeners=new Set<()=>void>()
  return {
    read:()=>value,
    subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}},
    update:(next:Tick)=>{
      if(value?.tabId===next.tabId && value.documentId===next.documentId && value.progress===next.progress)return
      value=next
      for(const listener of listeners) listener()
    },
  }
}
export function BrowserLoadProgress({state,meter}:{state:BrowserState;meter:ReturnType<typeof createLoadMeter>}) {
  const tick=useSyncExternalStore(meter.subscribe,meter.read,meter.read)
  const progress=tick && tick.tabId===state.tabId && tick.documentId===state.documentId ? tick.progress : state.progress ?? 0
  return <div role="progressbar" aria-label="网页加载进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
    className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-haze">
    <div className="browser-load-progress h-full bg-cinnabar" style={{transform:'scaleX('+Math.min(1,Math.max(.04,progress/100))+')'}}/>
  </div>
}
