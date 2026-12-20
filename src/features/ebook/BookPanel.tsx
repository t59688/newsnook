import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'

export function BookPanel({title, onClose, children, className='',leading,detail}:{title:string;onClose:()=>void;children:ReactNode;className?:string;leading?:ReactNode;detail?:string}){
  const ref=useRef<HTMLDialogElement>(null)
  const id=useId()
  useHardwareBackLayer(true,()=>{onClose();return true})
  useEffect(()=>{
    const dialog=ref.current
    if(!dialog?.open)dialog?.showModal()
    return ()=>dialog?.close()
  },[])
  return <dialog ref={ref} className={'bk-panel '+className} aria-labelledby={id}
    onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div className="bk-panel-inner">
      <div className="bk-panel-grip" aria-hidden />
      <header>{leading?<div className="bk-tool-heading"><span aria-hidden>{leading}</span><div><h2 id={id}>{title}</h2>{detail&&<p>{detail}</p>}</div></div>:<h2 id={id}>{title}</h2>}
        <button type="button" className="bk-icon" onClick={onClose} aria-label="关闭面板"><X size={18} aria-hidden/></button></header>
      <div className="bk-panel-content">{children}</div>
    </div>
  </dialog>
}
