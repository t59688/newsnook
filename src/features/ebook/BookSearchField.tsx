import { useId, useRef, type RefObject } from 'react'
import { Search, X } from 'lucide-react'

export function BookSearchField({label,placeholder,value,onChange,autoFocus,inputRef}:{
  label:string;placeholder:string;value:string;onChange:(value:string)=>void
  autoFocus?:boolean;inputRef?:RefObject<HTMLInputElement|null>
}){
  const id=useId(), fallbackRef=useRef<HTMLInputElement>(null)
  const ref=inputRef??fallbackRef
  return <div className="bk-search">
    <label className="bk-search-icon" htmlFor={id}><Search size={18} aria-hidden="true"/></label>
    <input id={id} ref={ref} type="search" data-field-focus="container" data-search-clear="custom"
      autoFocus={autoFocus} enterKeyHint="search" autoComplete="off"
      aria-label={label} placeholder={placeholder} value={value} onChange={event=>onChange(event.target.value)}/>
    {value&&<button type="button" className="bk-search-clear" aria-label="清除搜索" onClick={()=>{
      onChange('')
      ref.current?.focus()
    }}><X size={16} aria-hidden="true"/></button>}
  </div>
}
