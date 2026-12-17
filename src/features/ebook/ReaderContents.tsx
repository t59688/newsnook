import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, BookOpenText } from 'lucide-react'
import type { ContentsEntry } from './formats/contracts'
import { activeContentsEntry } from './readerInteraction'

export function ReaderContents({entries,current,count,pdf,onJump}:{
  entries:readonly ContentsEntry[];current:number;count:number;pdf:boolean;onJump:(index:number,anchor?:string)=>void
}){
  const [value,setValue]=useState('')
  const active=activeContentsEntry(entries,current)
  const selected=useRef<HTMLButtonElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const address=Number(value)
  const valid=Number.isInteger(address)&&address>=1&&address<=count
  const unit=pdf?'页':'节',label=pdf?'页码':'章节'
  useLayoutEffect(()=>{
    const row=selected.current,root=list.current
    if(!row||!root)return
    const a=row.getBoundingClientRect(),b=root.getBoundingClientRect()
    if(a.bottom>b.bottom||a.top<b.top)root.scrollTop+=a.top-b.top-(b.height-a.height)*.3
  },[active])
  return <div className="bk-contents">
    <form className="bk-contents-address" onSubmit={e=>{e.preventDefault();if(valid)onJump(address-1)}}>
      <label><span>{label}</span><input className="bk-field" data-field-focus="border" type="number"
        inputMode="numeric" value={value} min="1" max={count||1} placeholder={count?'1–'+count:'—'} onChange={e=>setValue(e.target.value)}/></label>
      <button className="bk-tool-primary" type="submit" disabled={!valid}>跳转<ArrowRight aria-hidden size={17}/></button>
    </form>
    {entries.length?<div className="bk-contents-index">
      <div className="bk-contents-caption"><h3>章节索引</h3><span>{unit}</span></div>
      <div className="bk-contents-list" ref={list}>
        {entries.map((entry,i)=><button type="button" className="bk-contents-row" key={i} ref={i===active?selected:undefined}
          style={{'--bk-outline-depth':Math.min(3,Math.max(0,entry.level??0))} as CSSProperties}
          data-root={!entry.level} aria-current={i===active?'location':undefined} onClick={()=>onJump(entry.section,entry.target)}>
          <span>{entry.title}</span><small>{entry.section+1}</small>
        </button>)}
      </div>
    </div>:<div className="bk-contents-empty"><BookOpenText size={22} aria-hidden/><p>此书未附目录，可按{label}跳转。</p></div>}
  </div>
}
