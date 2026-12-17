import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ArrowLeft, BookOpen, Clock3, FolderOpen, Grid2X2, List, MoreHorizontal, PanelLeft, Plus, Search, Star, Upload, X } from 'lucide-react'

import { BookPanel } from './BookPanel'
import type { TranslationPrefs } from '../translation/types'
import { booksRepository } from './repository'
import { importEbook } from './importBooks'
import { chooseBookFolder, hasNativeBookFolder, withScannedBook, type FolderBook } from './nativeFiles'
import { classifyBook, importFileLimit, type Book } from './model'
import './ebook.css'

const BookReader=lazy(()=>import('./BookReader'))
type Filter='all'|'recent'|'favorites'
type Scan = { files: FolderBook[]; local?: Map<string,File>; permit?:string; truncated:boolean }
type ImportJob = { label:string; run:()=>Promise<'duplicate'|'imported'> }
const filters:[Filter,string,typeof BookOpen][]=[['all','全部',BookOpen],['recent','最近',Clock3],['favorites','收藏',Star]]
const errorText=(err:unknown)=>err instanceof Error?err.message:'操作未完成。'

function BookCover({book}:{book:Book}){
  const [art,setArt]=useState<string>()
  useEffect(()=>{
    if(!book.cover){setArt(undefined);return}
    const url=URL.createObjectURL(book.cover);setArt(url)
    return ()=>URL.revokeObjectURL(url)
  },[book.cover])
  return <div className="bk-jacket" data-format={book.format} aria-hidden>
    {art?<img src={art} alt="" loading="lazy" onError={()=>setArt(undefined)}
      onLoad={e=>{if(e.currentTarget.naturalWidth<16 || e.currentTarget.naturalHeight<16)setArt(undefined)}}/>:<div className="bk-jacket-layout">
      <span>有所闻 · 藏书</span>
      <strong>{book.title}</strong>
      <span>{book.author||book.format.toUpperCase()}</span>
    </div>}
  </div>
}

export function BookShelf({onOpenNavigation,onBack,translationPrefs,onTranslationSettings,resumeTranslationBook,onConsumeResume}:{
  onOpenNavigation?:()=>void;onBack?:()=>void;translationPrefs:TranslationPrefs;onTranslationSettings:(id:string)=>void;
  resumeTranslationBook:string|null;onConsumeResume:()=>void;
}){
  const [books,setBooks]=useState<Book[]>([]),[loaded,setLoaded]=useState(false),[issue,setIssue]=useState('')
  const [filter,setFilter]=useState<Filter>('all'),[query,setQuery]=useState(''),[sort,setSort]=useState<'recent'|'title'>('recent')
  const [sortOpen,setSortOpen]=useState(false)
  const [layout,setLayout]=useState<'grid'|'list'>(()=>{try{return localStorage.getItem('newsnook:ebook:view')==='list'?'list':'grid'}catch{return 'grid'}})
  const [reading,setReading]=useState<Book|null>(null),[selection,setSelection]=useState<Book|null>(null)
  const [importOpen,setImportOpen]=useState(false),[scan,setScan]=useState<Scan|null>(null),[selectedKeys,setSelectedKeys]=useState<Set<string>>(new Set())
  const [pending,setPending]=useState(''),[notice,setNotice]=useState(''),[failed,setFailed]=useState<{label:string;reason:string}[]>([])
  const [removing,setRemoving]=useState(false),[changing,setChanging]=useState(false)
  const [bookTitle,setBookTitle]=useState(''),[bookAuthor,setBookAuthor]=useState('')
  const fileInput=useRef<HTMLInputElement>(null),folderInput=useRef<HTMLInputElement>(null)
  const operation=useRef(false)

  const refresh=useCallback(async()=>{
    try{setBooks(await booksRepository.list());setIssue('')}
    catch(err){setIssue(errorText(err))}
    finally{setLoaded(true)}
  },[])
  useEffect(()=>{void refresh()},[refresh])
  useEffect(()=>{
    if(!resumeTranslationBook)return
    let current=true
    void booksRepository.get(resumeTranslationBook).then(book=>{
      if(current&&book)setReading(book)
    }).catch(()=>{if(current)setNotice('暂时无法恢复上次阅读。')}).finally(()=>{if(current)onConsumeResume()})
    return ()=>{current=false}
  },[onConsumeResume,resumeTranslationBook])
  useEffect(()=>{folderInput.current?.setAttribute('webkitdirectory','')},[])

  const all=[...books].sort((a,b)=>(b.openedAt??b.importedAt)-(a.openedAt??a.importedAt)||a.title.localeCompare(b.title,'zh-Hans-CN'))
  const recent=all.filter(book=>book.openedAt).slice(0,18)
  const current=recent.find(book=>book.progress<100)
  const visible=(filter==='recent'?recent:filter==='favorites'?all.filter(b=>b.favorite):all).filter(book=>{
    const needle=query.trim().toLocaleLowerCase()
    return !needle||(book.title+' '+(book.author??'')+' '+book.name).toLocaleLowerCase().includes(needle)
  }).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,'zh-Hans-CN'):0)

  async function importJobs(jobs:ImportJob[]){
    if(operation.current||!jobs.length)return
    operation.current=true
    setFailed([]);setNotice('')
    let added=0,duplicates=0
    const errors:typeof failed=[]
    try{
      for(let i=0;i<jobs.length;i++){
        const job=jobs[i]
        setPending('导入 '+(i+1)+' / '+jobs.length+' · '+job.label)
        try{
          if(await job.run()==='imported')added++
          else duplicates++
        }catch(err){errors.push({label:job.label,reason:errorText(err)})}
      }
      await refresh()
      setFilter('all')
      setNotice([added?'已导入 '+added+' 本':'',duplicates?'已跳过 '+duplicates+' 份重复文件':'',errors.length?'有 '+errors.length+' 个文件未导入':''].filter(Boolean).join(' · '))
      setFailed(errors)
    }finally{setPending('');operation.current=false}
  }

  const importSelection=(event:ChangeEvent<HTMLInputElement>)=>{
    const files=Array.from(event.target.files??[])
    event.target.value=''
    if(files.length)void importJobs(files.map(f=>({label:f.name,run:()=>importEbook(f)})))
  }
  const bindScan=(data:Scan)=>{
    setScan(data)
    setSelectedKeys(new Set(data.files.filter(f=>f.available).map(f=>f.key)))
  }
  const scanWeb=(event:ChangeEvent<HTMLInputElement>)=>{
    const files=Array.from(event.target.files??[])
    event.target.value=''
    if(!files.length)return
    const data:Scan={files:[],local:new Map(),truncated:false}
    for(const f of files){
      const format=classifyBook(f.name)
      if(!format)continue
      if(data.files.length>=1200){data.truncated=true;break}
      const key=String(data.files.length), path=(f.webkitRelativePath||f.name).split('/').slice(0,-1).join('/')
      const available=f.size<=importFileLimit(format)
      data.files.push({key,name:f.name,path,bytes:f.size,available})
      if(available)data.local?.set(key,f)
    }
    bindScan(data)
  }
  const chooseFolder=async()=>{
    setImportOpen(false);setFailed([]);setNotice('')
    if(!hasNativeBookFolder()){folderInput.current?.click();return}
    setPending('正在扫描授权文件夹…')
    try{
      const result=await chooseBookFolder()
      if(!result.canceled&&result.selection){
        bindScan({permit:result.selection,files:result.entries??[],truncated:Boolean(result.truncated)})
      }
    }catch(err){setNotice(errorText(err))}
    finally{setPending('')}
  }
  const scanImport=()=>{
    if(!scan)return
    const captured=scan
    setScan(null)
    void importJobs(captured.files.filter(f=>f.available&&selectedKeys.has(f.key)).map(f=>({
      label:f.name,run:()=>{
        const file=captured.local?.get(f.key)
        if(file)return importEbook(file)
        if(captured.permit)return withScannedBook(captured.permit,f.key,importEbook)
        return Promise.reject(new Error('文件未获访问授权。'))
      },
    })))
  }
  const showDetails=(book:Book)=>{setSelection(book);setBookTitle(book.title);setBookAuthor(book.author??'');setRemoving(false);setChanging(false)}
  async function toggleFavorite(book:Book){
    try{await booksRepository.update(book.id,{favorite:!book.favorite});await refresh();setNotice(book.favorite?'已移出收藏。':'已加入收藏。')}
    catch(err){setNotice(errorText(err))}
    setSelection(null)
  }
  async function applyDetails(){
    if(!selection||!bookTitle.trim())return
    try{await booksRepository.update(selection.id,{title:bookTitle.trim(),author:bookAuthor.trim()});setSelection(null);await refresh()}
    catch(err){setNotice(errorText(err))}
  }
  async function removeBook(){
    if(!selection)return
    try{await booksRepository.delete(selection.id);setSelection(null);await refresh();setNotice('已从书架移除。')}
    catch(err){setNotice(errorText(err))}
  }
  const view=(kind:'grid'|'list')=>{
    setLayout(kind)
    try{localStorage.setItem('newsnook:ebook:view',kind)}catch{/* display choice is optional */}
  }

  return <section className="bk-shelf editorial-feed-scroll" aria-label="书架">
    <div className="bk-shelf-inner">
      <header className="bk-shelf-head">
        <div className="bk-shelf-title">
          {onOpenNavigation?<button className="bk-icon" onClick={onOpenNavigation} aria-label="打开导航"><PanelLeft size={20}/></button>:
            onBack&&<button className="bk-icon" onClick={onBack} aria-label="退出书架"><ArrowLeft size={21}/></button>}
          <h1>书架</h1>
        </div>
        {books.length>0&&<button className="bk-shelf-import" type="button" disabled={Boolean(pending)} onClick={()=>setImportOpen(true)}><Plus size={18}/>导入</button>}
      </header>

      {!loaded&&<div className="bk-shelf-message" role="status">正在打开书架…</div>}
      {issue&&<div className="bk-shelf-message" role="alert"><p>{issue}</p><button className="bk-btn" onClick={()=>void refresh()}>重试</button></div>}
      {(pending||notice)&&<div role="status" className="bk-status">
        {pending&&<span className="bk-spinner" aria-hidden />}{pending||notice}
        {!pending&&<button className="bk-icon" onClick={()=>{setNotice('');setFailed([])}} aria-label="关闭导入消息"><X size={16}/></button>}
      </div>}
      {failed.length>0&&<details className="bk-import-feedback"><summary>查看未导入的文件</summary>
        {failed.map((f,i)=><p key={i}>{f.label}：{f.reason}</p>)}
      </details>}

      {loaded&&!issue&&books.length===0&&<div className="bk-empty">
        <div className="bk-booktrip" aria-hidden>
          <div><b>卷</b><span>EPUB</span></div><div><b>阅</b><span>PDF</span></div><div><b>札</b><span>TXT · MD</span></div>
        </div>
        <p className="bk-kicker">私人书库 · 离线阅读</p>
        <h2>把想读的书放在这里</h2>
        <p>EPUB、PDF、TXT 与 Markdown。阅读进度、摘录和书签随书保存在本机。</p>
        <div className="bk-empty-actions">
          <button className="bk-btn bk-primary" disabled={Boolean(pending)} onClick={()=>fileInput.current?.click()}><Upload size={17}/> 选取文件</button>
          <button className="bk-btn" disabled={Boolean(pending)} onClick={()=>void chooseFolder()}><FolderOpen size={17}/> 扫描文件夹</button>
        </div>
      </div>}

      {books.length>0&&<>
        {!query&&filter==='all'&&current&&<section className="bk-resume" aria-label="继续阅读">
          <button className="bk-resume-button" onClick={()=>setReading(current)}>
            <BookCover book={current}/>
            <div>
              <p className="bk-kicker"><Clock3 size={13}/> 接着读</p>
              <h2>{current.title}</h2>
              <p>{current.author||current.format.toUpperCase()} <span aria-hidden>·</span> 已读 {current.progress}%</p>
              <div className="bk-progress" aria-hidden><div style={{width:current.progress+'%'}}/></div>
            </div>
            <BookOpen size={19} className="bk-resume-icon" aria-hidden/>
          </button>
        </section>}

        <div className="bk-shelf-tools">
          <div className="bk-shelf-filter" role="group" aria-label="书架筛选">
            {filters.map(([key,label,Icon])=><button key={key} aria-pressed={key===filter} onClick={()=>setFilter(key)}><Icon size={15}/>{label}</button>)}
          </div>
          <div className="bk-search-row"><label className="bk-search"><Search size={18}/><input type="search" placeholder="搜索书名或作者" aria-label="搜索书架" value={query} onChange={e=>setQuery(e.target.value)}/></label>
            <button className="bk-icon bk-layout-button" aria-label={layout==='grid'?'切换为列表':'切换为书墙'} onClick={()=>view(layout==='grid'?'list':'grid')}>{layout==='grid'?<List size={19}/>:<Grid2X2 size={19}/>}</button>
          </div>
          <div className="bk-count"><span>{visible.length} 本</span><button className="bk-shelf-sort" aria-haspopup="dialog" aria-label={'书架排序：'+(sort==='recent'?'最近阅读':'按书名')} onClick={()=>setSortOpen(true)}>
            {sort==='recent'?'最近阅读':'按书名'}<svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </button></div>
        </div>
        {!visible.length&&<div className="bk-shelf-message"><p>{query?'没有匹配的图书':filter==='favorites'?'还没有收藏的图书':'还没有阅读记录'}</p>{query&&<button className="bk-btn" onClick={()=>setQuery('')}>清除搜索</button>}</div>}
        <div className={'bk-book-grid '+(layout==='list'?'bk-book-list':'')}>
          {visible.map(book=><article key={book.id} className="bk-book">
            <button className="bk-book-open" onClick={()=>setReading(book)} aria-label={'阅读 '+book.title}>
              <BookCover book={book}/>
              <div className="bk-book-caption"><h2 title={book.title}>{book.title}</h2>
                {book.author&&<p title={book.author}>{book.author}</p>}
                <span>{book.format.toUpperCase()} {book.openedAt&&<>· {book.progress===100?'已读完':book.progress+'%'}</>}</span>
              </div>
            </button>
            <button className="bk-book-more bk-icon" onClick={()=>showDetails(book)} aria-label={book.title+' 的选项'}>{book.favorite?<Star size={17} fill="currentColor"/>:<MoreHorizontal size={18}/>}</button>
          </article>)}
        </div>
      </>}
    </div>
    <input className="bk-sr" tabIndex={-1} ref={fileInput} type="file" multiple accept=".epub,.pdf,.txt,.md,.markdown,application/epub+zip,application/pdf,text/plain,text/markdown" onChange={importSelection}/>
    <input className="bk-sr" tabIndex={-1} ref={folderInput} type="file" multiple onChange={scanWeb}/>
    {sortOpen&&<BookPanel title="书架排序" onClose={()=>setSortOpen(false)}>
      {([['recent','最近阅读','未打开的书按导入时间排序'],['title','按书名','按书名排列']] as const).map(([key,label,hint])=>
        <button key={key} className={'bk-list-row bk-sort-option '+(sort===key?'bk-on':'')} aria-pressed={sort===key} onClick={()=>{setSort(key);setSortOpen(false)}}>
          <span>{label}<small>{hint}</small></span><span className="bk-sort-dot" aria-hidden />
        </button>)}
    </BookPanel>}
    {importOpen&&<BookPanel title="把书放进书架" onClose={()=>setImportOpen(false)}>
      <button className="bk-list-row bk-picker" onClick={()=>{setImportOpen(false);fileInput.current?.click()}}><Upload size={20}/><span>选取文件<small>可一次导入多本</small></span></button>
      <button className="bk-list-row bk-picker" onClick={()=>void chooseFolder()}><FolderOpen size={20}/><span>扫描文件夹<small>查找授权文件夹及子目录</small></span></button>
      <p className="bk-muted">支持 EPUB、PDF、TXT 和 Markdown。所有图书保存在本机。</p>
    </BookPanel>}
    {scan&&<BookPanel title="选择要导入的图书" onClose={()=>setScan(null)}>
      <div className="bk-scan-top"><p>找到 {scan.files.length} 个文件，已选 {selectedKeys.size} 个。</p>
        {!!scan.files.length&&<button className="bk-btn" onClick={()=>setSelectedKeys(selectedKeys.size?new Set():new Set(scan.files.filter(x=>x.available).map(x=>x.key)))}>{selectedKeys.size?'取消全选':'全选'}</button>}
      </div>
      {scan.truncated&&<p className="bk-muted">已达到单次搜索上限。可继续选择更小的子文件夹。</p>}
      {!scan.files.length&&<p className="bk-muted">此目录没有支持的电子书。可以试试另一个目录。</p>}
      <div className="bk-scan-list">{scan.files.map(f=><label key={f.key}>
        <input type="checkbox" checked={selectedKeys.has(f.key)} disabled={!f.available} onChange={e=>{
          const next=new Set(selectedKeys);if(e.target.checked)next.add(f.key);else next.delete(f.key);setSelectedKeys(next)
        }}/><span>{f.name}<small>{f.available?f.path||'所选文件夹':'超过单文件大小上限'}</small></span>
      </label>)}</div>
      <button className="bk-btn bk-primary" disabled={!selectedKeys.size} onClick={scanImport}>导入所选图书</button>
    </BookPanel>}
    {selection&&<BookPanel title={selection.title} onClose={()=>setSelection(null)}>
      {removing? <div className="bk-form"><p>移除这本书及其本机书签、笔记和进度？原文件保留。</p><div className="bk-form-actions"><button className="bk-btn" onClick={()=>setRemoving(false)}>取消</button><button className="bk-btn bk-primary" onClick={()=>void removeBook()}>确认移除</button></div></div>
        :changing? <div className="bk-form"><label>书名<input value={bookTitle} maxLength={180} onChange={e=>setBookTitle(e.target.value)}/></label><label>作者<input value={bookAuthor} maxLength={160} onChange={e=>setBookAuthor(e.target.value)}/></label><button className="bk-btn bk-primary" disabled={!bookTitle.trim()} onClick={()=>void applyDetails()}>保存信息</button></div>
        :<div className="bk-form">
          <button className="bk-list-row" onClick={()=>void toggleFavorite(selection)}>{selection.favorite?'取消收藏':'加入收藏'}<Star size={16}/></button>
          <button className="bk-list-row" onClick={()=>setChanging(true)}>编辑书名与作者</button>
          <button className="bk-list-row" onClick={()=>setRemoving(true)}>从书架移除</button>
        </div>}
    </BookPanel>}
    {reading&&<Suspense fallback={<div className="bk-reader-pending" role="status">正在打开图书…</div>}>
      <BookReader key={reading.id} book={reading} translationPrefs={translationPrefs} onTranslationSettings={()=>{setReading(null);onTranslationSettings(reading.id)}} onClose={()=>{setReading(null);void refresh()}}/>
    </Suspense>}
  </section>
}
