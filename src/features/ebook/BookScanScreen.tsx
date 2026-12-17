import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowLeft, ArrowDownToLine, Check, FolderOpen, RefreshCw, ShieldCheck } from 'lucide-react'
import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import { BookSearchField } from './BookSearchField'
import { FolioBookSignal } from './FolioLoading'
import { importEbook } from './importBooks'
import { classifyBook } from './model'
import { forgetBookScan, hasNativeBookFolder, scanNativeBooks, sharedBookStatus, withScannedBook, type FolderBook, type ScanProgress } from './nativeFiles'
import { catalogBrowserFiles, emptyScanProgress, matchesCatalog, scanPath, selectScanScope, type ScanCatalog, type ScanSource } from './scanCatalog'

export type ScanImport={label:string;run:()=>Promise<'duplicate'|'imported'>}
type Phase='starting'|'permission'|'scanning'|'results'|'canceled'|'error'
type CatalogEntry={file:FolderBook;kind:string;where:string;searchable:string}
const fmt=new Intl.NumberFormat('zh-CN')
const typeOrder=['PDF','EPUB','TXT','MD']
const scanKind=(file:FolderBook)=>classifyBook(file.name)?.toUpperCase()??'书目'
function sizeLabel(bytes:number){
  if(bytes<=0)return ''
  return bytes>=1048576?fmt.format(Math.round(bytes/104857.6)/10)+' MB':Math.max(1,Math.round(bytes/1024))+' KB'
}
const CatalogRow=memo(function CatalogRow({entry,index,checked,onToggle,onKey}:{entry:CatalogEntry;index:number;checked:boolean;onToggle:(key:string,checked:boolean)=>void;onKey:(event:KeyboardEvent<HTMLInputElement>,index:number)=>void}){
  const {file,kind,where}=entry
  return <label className="bk-scan-entry" data-selected={checked} data-disabled={!file.available}>
    <span className="bk-scan-filemark" aria-hidden="true">{kind}</span>
    <span className="bk-scan-filedata">
      <strong>{file.name}</strong>
      <small><span>{where}</span>{file.available&&file.bytes>0&&<span className="bk-scan-bytes">{sizeLabel(file.bytes)}</span>}{!file.available&&<span className="bk-scan-bytes">{file.bytes?'不可导入':'空文件'}</span>}</small>
    </span>
    <input type="checkbox" className="bk-sr bk-scan-check" data-entry-index={index}
      aria-label={file.name} checked={checked} disabled={!file.available} onKeyDown={event=>onKey(event,index)}
      onChange={event=>onToggle(file.key,event.currentTarget.checked)}/>
    <span className="bk-scan-pick" aria-hidden="true"><Check strokeWidth={2.3} size={14}/></span>
  </label>
})

export function BookScanScreen({source,browserFiles,onChooseBrowserFolder,onClose,onPickFolder,onImport}:{
  source:ScanSource;browserFiles?:File[];onChooseBrowserFolder:()=>void;onClose:()=>void;onPickFolder:()=>void;
  onImport:(jobs:ScanImport[],permit?:string)=>void
}){
  const native=hasNativeBookFolder(),device=source==='device'
  const [phase,setPhase]=useState<Phase>('starting'),[progress,setProgress]=useState<ScanProgress>(()=>emptyScanProgress(''))
  const [catalog,setCatalog]=useState<ScanCatalog>(),[picked,setPicked]=useState<Set<string>>(()=>new Set())
  const [query,setQuery]=useState(''),[type,setType]=useState('all'),[problem,setProblem]=useState(''),[denied,setDenied]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),list=useRef<HTMLDivElement>(null)
  const job=useRef<AbortController|undefined>(undefined),permit=useRef<string|undefined>(undefined),handedOff=useRef(false)
  const onCloseRef=useRef(onClose);onCloseRef.current=onClose

  const reset=(value:ScanCatalog)=>{
    permit.current=value.permit
    setCatalog(value);setProgress(value.progress);setPicked(new Set());setType('all');setPhase('results')
  }
  const fresh=()=>{
    job.current?.abort()
    const run=new AbortController()
    job.current=run
    return run
  }
  const runNative=async(previousFolder?:string)=>{
    const run=fresh(),scanId=crypto.randomUUID()
    setProgress(emptyScanProgress(scanId));setDenied(false);setProblem('');setPhase('starting')
    try{
      const result=await scanNativeBooks({scanId,device,previousFolder,signal:run.signal,onProgress:value=>{setProgress(value);setPhase('scanning')}})
      if(run.signal.aborted)return
      if(result.denied){setDenied(true);setPhase('permission');return}
      if(result.unavailable){
        permit.current=undefined
        setProblem(device?'此设备暂时无法扫描共享存储。':'文件夹访问已失效，请重新选择。');setPhase('error');return
      }
      if(result.canceled||!result.selection){setPhase('canceled');return}
      reset({entries:result.entries??[],progress:result.progress??emptyScanProgress(scanId),truncated:Boolean(result.truncated),permit:result.selection})
    }catch(error){
      if(!run.signal.aborted){setProblem(error instanceof Error?error.message:'暂时无法扫描。');setPhase('error')}
    }
  }
  const runRef=useRef(runNative);runRef.current=runNative
  useEffect(()=>{
    const node=dialog.current
    if(node&&!node.open)node.showModal()
    heading.current?.focus({preventScroll:true})
    const initial=new AbortController()
    job.current=initial
    const visual=window.visualViewport
    let frame=0
    const size=()=>{
      if(frame)return
      frame=requestAnimationFrame(()=>{
        frame=0
        if(visual&&node)node.style.setProperty('--bk-scan-visible-height',visual.height+'px')
      })
    }
    visual?.addEventListener('resize',size)
    size()
    // External system pickers must only be opened once, including React's development effect probe.
    const launch=setTimeout(()=>{
      if(!native)return
      if(!device){void runRef.current();return}
      void sharedBookStatus().then(state=>{
        if(!node?.open||initial.signal.aborted)return
        if(state==='ready')void runRef.current()
        else if(state==='permission')setPhase('permission')
        else {setProblem('此设备暂时无法扫描共享存储。');setPhase('error')}
      }).catch(()=>{if(node?.open&&!initial.signal.aborted){setProblem('暂时无法读取设备权限。');setPhase('error')}})
    },0)
    return ()=>{
      clearTimeout(launch);cancelAnimationFrame(frame);visual?.removeEventListener('resize',size)
      initial.abort();job.current?.abort()
      if(permit.current&&!handedOff.current)void forgetBookScan(permit.current).catch(()=>{})
      if(node?.open)node.close()
    }
  },[device,native])
  useEffect(()=>{
    if(native||!browserFiles)return
    const run=fresh(),scanId=crypto.randomUUID()
    setProgress(emptyScanProgress(scanId));setPhase('scanning')
    void catalogBrowserFiles(browserFiles,scanId,run.signal,setProgress).then(result=>{
      if(!run.signal.aborted)reset(result)
    }).catch(()=>{if(!run.signal.aborted){setProblem('暂时无法读取所选文件夹。');setPhase('error')}})
    return ()=>run.abort()
  },[browserFiles,native])

  const close=useCallback(()=>{
    job.current?.abort()
    onCloseRef.current()
  },[])
  useHardwareBackLayer(true,()=>{close();return true})
  const stop=()=>{job.current?.abort();setPhase('canceled')}
  const rescan=()=>{
    if(!native){onChooseBrowserFolder();return}
    void runNative(device?undefined:permit.current)
  }
  const pickOther=()=>{if(device)onPickFolder();else if(native)void runNative();else onChooseBrowserFolder()}
  const deferredQuery=useDeferredValue(query)
  const rows=useMemo<CatalogEntry[]>(()=>catalog?.entries.map(file=>{
    const kind=scanKind(file),where=scanPath(file.path)||'所选文件夹'
    return {file,kind,where,searchable:(file.name+' '+where+' '+file.path+' '+kind).toLocaleLowerCase()}
  })??[],[catalog])
  const types=useMemo(()=>typeOrder.filter(kind=>rows.some(row=>row.kind===kind)),[rows])
  const visible=useMemo(()=>rows.filter(row=>(type==='all'||row.kind===type)&&matchesCatalog(row.searchable,deferredQuery)),[rows,type,deferredQuery])
  const eligible=useMemo(()=>visible.filter(row=>row.file.available).map(row=>row.file.key),[visible])
  const allInView=eligible.length>0&&eligible.every(key=>picked.has(key))
  const toggle=useCallback((key:string,checked:boolean)=>setPicked(previous=>selectScanScope(previous,[key],checked)),[])
  const virtual=useVirtualizer({
    count:visible.length,getScrollElement:()=>list.current,estimateSize:()=>69,
    getItemKey:index=>visible[index]?.file.key??index,overscan:5,
  })
  useEffect(()=>{list.current?.scrollTo({top:0})},[deferredQuery,type])
  const keyMove=(event:KeyboardEvent<HTMLInputElement>,index:number)=>{
    const key=event.key
    if(!['ArrowUp','ArrowDown','Home','End'].includes(key))return
    const direction=key==='ArrowUp'||key==='End'?-1:1
    let next=key==='Home'?0:key==='End'?visible.length-1:index+direction
    while(next>=0&&next<visible.length&&!visible[next]?.file.available)next+=direction
    if(next<0||next>=visible.length)return
    event.preventDefault()
    virtual.scrollToIndex(next,{align:'auto'})
    let tries=0
    const focus=()=>{
      const input=list.current?.querySelector<HTMLInputElement>('[data-entry-index="'+next+'"]')
      if(input)input.focus({preventScroll:true})
      else if(list.current&&++tries<5)requestAnimationFrame(focus)
    }
    requestAnimationFrame(focus)
  }
  const importSelected=()=>{
    if(!catalog||!picked.size)return
    const entries=catalog.entries.filter(file=>picked.has(file.key)&&file.available)
    if(!entries.length)return
    const jobs=entries.map(file=>({label:file.name,run:()=>{
      const local=catalog.browserFiles?.[Number(file.key)]
      if(local)return importEbook(local)
      if(catalog.permit)return withScannedBook(catalog.permit,file.key,importEbook)
      return Promise.reject(new Error('文件访问已失效，请重新扫描。'))
    }}))
    handedOff.current=true
    onImport(jobs,catalog.permit)
  }
  const title=phase==='results'?'扫描结果':device?'扫描设备':'扫描文件夹'
  const busy=phase==='starting'||phase==='scanning'
  const actualFilter=type!=='all'||Boolean(deferredQuery.trim())
  return <dialog className="bk-scan-frame" ref={dialog} data-phase={phase} aria-labelledby="bk-scan-title"
    onCancel={event=>{event.preventDefault();close()}}>
    <div className="bk-scan-layout">
      <header className="bk-scan-header">
        <button type="button" className="bk-scan-back" aria-label="返回书架" onClick={close}><ArrowLeft size={21}/></button>
        <div className="bk-scan-titlebar"><p>FOLIO <span aria-hidden>·</span> 导入</p><h2 id="bk-scan-title" ref={heading} tabIndex={-1}>{title}</h2></div>
        {phase==='results'&&<button className="bk-scan-rescan" onClick={rescan}><RefreshCw size={15}/>{native?'重新扫描':'重选文件夹'}</button>}
        {busy&&<button className="bk-scan-rescan" onClick={stop}>取消</button>}
      </header>
      {phase==='results'&&catalog?<>
        <div className="bk-scan-summary" data-scan-millis={Math.round(catalog.progress.elapsedMs)}>
          <div><small>{device?'本机共享存储':'授权文件夹'}</small><p><strong>{fmt.format(rows.length)}</strong> 本电子书</p></div>
          <span className="bk-scan-done"><Check size={14}/>扫描完成</span>
        </div>
        {rows.length>0&&<>
          <div className="bk-scan-query"><BookSearchField label="筛选扫描结果" placeholder="搜索书名或文件夹" value={query} onChange={setQuery}/></div>
          <div className="bk-scan-list-head">
            {types.length>1?<div className="bk-scan-types" role="group" aria-label="按格式筛选">{['all',...types].map(kind=>
              <button key={kind} aria-pressed={type===kind} onClick={()=>setType(kind)}>{kind==='all'?'全部':kind}</button>)}</div>
              :<span className="bk-scan-scope">{actualFilter?'匹配 '+visible.length+' 本':'已发现图书'}</span>}
            <button type="button" className="bk-scan-selectall" disabled={!eligible.length||query!==deferredQuery}
              onClick={()=>setPicked(previous=>selectScanScope(previous,eligible,!allInView))}
              aria-label={allInView?'取消当前列表的选择':'全选当前列表的 '+eligible.length+' 本'}>
              {allInView?'取消全选':actualFilter?'全选结果':'全选'}{eligible.length>0&&<small>{eligible.length}</small>}
            </button>
          </div>
        </>}
        {catalog.truncated&&<p className="bk-scan-limit">已达到扫描上限，可选择更小的文件夹继续。</p>}
        {visible.length===0?<div className="bk-scan-empty"><FolderOpen size={30} strokeWidth={1.4}/><strong>{rows.length?'没有匹配的图书':'尚未找到电子书'}</strong><p>{rows.length?'试试其他关键词或文件格式。':'可以重扫，或选择其他文件夹。'}</p>{rows.length?<button onClick={()=>{setType('all');setQuery('')}}>清除筛选</button>:<button onClick={pickOther}>选择文件夹</button>}</div>
          :<div className="bk-scan-scroll" ref={list} aria-label="扫描到的图书，可用方向键浏览">
            <div className="bk-scan-virtual" role="list" style={{height:virtual.getTotalSize()}}>
              {virtual.getVirtualItems().map(item=><div key={item.key} role="listitem" aria-setsize={visible.length} aria-posinset={item.index+1}
                ref={virtual.measureElement} data-index={item.index} className="bk-scan-virtual-row" style={{transform:'translateY('+item.start+'px)'}}>
                <CatalogRow entry={visible[item.index]} index={item.index} checked={picked.has(visible[item.index].file.key)} onToggle={toggle} onKey={keyMove}/>
              </div>)}
            </div>
          </div>}
        <footer className="bk-scan-footer">
          <div><span>已选 <strong>{fmt.format(picked.size)}</strong> 本</span><small>{picked.size?'导入到书架':'选中图书后导入'}</small></div>
          <button type="button" aria-label={picked.size?'导入 '+picked.size+' 本图书':'导入图书'} disabled={!picked.size} className="bk-scan-primary" onClick={importSelected}><ArrowDownToLine size={17}/>导入{picked.size>0?' '+picked.size+' 本':''}</button>
        </footer>
      </>:<div className="bk-scan-between">
        <div className="bk-scan-stage" key={phase==='starting'?'working':phase==='scanning'?'working':phase}>
          <FolioBookSignal scan={busy}/>
          {busy?<>
            <h3>{phase==='scanning'?'正在扫描':'准备扫描'}</h3>
            <p role="status" aria-live="polite">{phase==='scanning'?'正在查找可导入的电子书。':'等待系统文件访问。'}</p>
            <div className="bk-scan-progress" role="group" aria-label="扫描进度" data-visited={progress.visited} data-folders={progress.folders} data-found={progress.found}>
              <div><strong>{fmt.format(progress.folders)}</strong><span>已访问文件夹</span></div>
              <div><strong>{fmt.format(progress.visited)}</strong><span>已检查条目</span></div>
              <div><strong>{fmt.format(progress.found)}</strong><span>已发现图书</span></div>
            </div>
          </>:phase==='permission'?<>
            <h3>在设备上查找电子书</h3>
            <p>{denied?'尚未取得共享存储权限。你也可以直接选择文件夹。':'允许访问设备共享存储后，即可查找 PDF、EPUB、TXT 和 Markdown。'}</p>
            <small className="bk-scan-privacy"><ShieldCheck size={16}/>勾选并确认后才读取文件</small>
            <button className="bk-scan-primary" onClick={()=>void runNative()}>前往系统授权</button>
            <button className="bk-scan-secondary" onClick={pickOther}>改用文件夹</button>
          </>:<>
            <h3>{phase==='canceled'?'扫描已取消':'暂时无法扫描'}</h3>
            <p role={phase==='error'?'alert':'status'}>{problem||'可以重新开始，或返回书架。'}</p>
            <button className="bk-scan-primary" onClick={rescan}><RefreshCw size={16}/>{native?'重新扫描':'重选文件夹'}</button>
            {device&&<button className="bk-scan-secondary" onClick={pickOther}>改用文件夹</button>}
          </>}
        </div>
      </div>}
    </div>
  </dialog>
}
