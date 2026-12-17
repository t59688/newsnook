import { useEffect, useState } from 'react'
import type { BookFormat } from './model'

/** One ink-and-paper mark shared by the opening book and on-device scan. */
export function FolioBookSignal({scan=false}:{scan?:boolean}){
  return <span className="bk-folio-signal" data-scan={scan||undefined} aria-hidden="true">
    <svg viewBox="0 0 112 96" fill="none">
      <path className="bk-signal-guide" d="M10 24V13h11m70 0h11v11m0 48v11H91m-70 0H10V72"/>
      <path className="bk-signal-base" d="M19 31c16 0 29 3 37 10 8-7 21-10 37-10v40c-16 0-29 2-37 8-8-6-21-8-37-8V31Z"/>
      <path className="bk-signal-page" d="M24 24c15 1 24 5 32 12 8-7 17-11 32-12v41c-15 1-24 4-32 11-8-7-17-10-32-11V24Z"/>
      <path className="bk-signal-ink" d="M32 38c8 1 13 3 18 7m-18 2c8 1 13 3 18 7m12-9c5-4 10-6 18-7m-18 16c5-4 10-6 18-7M56 36v39"/>
      <path className="bk-signal-leaf" d="M56 36c8-8 14-14 28-15l-5 39c-10 1-17 7-23 15V36Z"/>
      <path className="bk-signal-sweep" d="M14 40h84"/>
    </svg>
  </span>
}

/** A single quiet cue for slow, visible page work; a quick turn stays unmarked. */
export function FolioPagePending({placement='flow'}:{placement?:'flow'|'turn'}){
  const [visible,setVisible]=useState(false)
  useEffect(()=>{
    const timer=setTimeout(()=>setVisible(true),260)
    return ()=>clearTimeout(timer)
  },[])
  if(!visible)return null
  return <div className="bk-folio-page-pending" data-placement={placement} role="status" aria-label="正在准备页面">
    <div className="bk-reader-loading-track" aria-hidden><span/></div>
  </div>
}

export function FolioReaderLoading({title,format,className=''}:{title:string;format:BookFormat;className?:string}){
  return <div className={'bk-reader-loading '+className} role="status" aria-live="polite" aria-label={'正在打开 '+title}>
    <div className="bk-reader-loading-mark">
      <FolioBookSignal/>
      <div className="bk-reader-loading-kicker"><i>FOLIO</i><span aria-hidden>·</span>{format.toUpperCase()}</div>
      <strong title={title}>{title}</strong>
      <p>正在打开图书</p>
      <div className="bk-reader-loading-track" aria-hidden><span/></div>
    </div>
  </div>
}
