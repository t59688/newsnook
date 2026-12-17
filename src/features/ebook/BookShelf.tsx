import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ArrowLeft, BookOpen, BookmarkCheck, Check, Clock3, FolderOpen, Grid2X2, Image, List, Moon, MoreHorizontal, NotebookPen, PanelLeft, Plus, ScanSearch, Search, Star, Sun, Upload, X } from 'lucide-react'

import { BookPanel } from './BookPanel'
import { BookSearchField } from './BookSearchField'
import { BookCover } from './BookCover'
import { NotesArchive } from './NotesArchive'
import { coverDesigns } from './libraryDesign'
import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import type { TranslationPrefs } from '../translation/types'
import { booksRepository } from './repository'
import { importEbook } from './importBooks'
import { pdfCoverRevision, pdfShelfCover, useOriginalShelfCovers } from './shelfCovers'
import { cancelSharedBooks, chooseBookFolder, forgetBookScan, hasNativeBookFolder, scanSharedBooks, sharedBookStatus, withScannedBook,
  type FolderBook, type SharedBookStatus } from './nativeFiles'
import { classifyBook, importFileLimit, type Annotation, type Book } from './model'
import './ebook.css'
import './folio.css'

const BookReader=lazy(()=>import('./BookReader'))
type Filter='all'|'recent'|'favorites'|'finished'
type View='library'|'notes'|'history'
type Scan = { files: FolderBook[]; local?: Map<string,File>; permit?:string; truncated:boolean; device?:boolean; scanMillis?:number }
type ImportJob = { label:string; run:()=>Promise<'duplicate'|'imported'> }
const filters:[Filter,string,typeof BookOpen][]=[['all','全部',BookOpen],['recent','最近',Clock3],['favorites','收藏',Star],['finished','已读完',BookmarkCheck]]
const errorText=(err:unknown)=>err instanceof Error?err.message:'操作未完成。'

export function BookShelf({onOpenNavigation,onBack,translationPrefs,onTranslationSettings,resumeTranslationBook,onConsumeResume,resolvedTheme,onToggleTheme}:{
  onOpenNavigation?:()=>void;onBack?:()=>void;translationPrefs:TranslationPrefs;onTranslationSettings:(id:string)=>void;
  resumeTranslationBook:string|null;onConsumeResume:()=>void;
  resolvedTheme:'light'|'dark';onToggleTheme:()=>void;
}){
  const [books,setBooks]=useState<Book[]>([]),[loaded,setLoaded]=useState(false),[issue,setIssue]=useState('')
  const [page,setPage]=useState<View>('library'),[searchOpen,setSearchOpen]=useState(false)
  const [editingCover,setEditingCover]=useState(false),[loadingCover,setLoadingCover]=useState(false)
  const searchInput=useRef<HTMLInputElement>(null),shelf=useRef<HTMLElement>(null)
  const [filter,setFilter]=useState<Filter>('all'),[query,setQuery]=useState(''),[sort,setSort]=useState<'recent'|'title'>('recent')
  const [sortOpen,setSortOpen]=useState(false)
  const [layout,setLayout]=useState<'grid'|'list'>(()=>{try{return localStorage.getItem('newsnook:ebook:view')==='list'?'list':'grid'}catch{return 'grid'}})
  const [reading,setReading]=useState<Book|null>(null),[selection,setSelection]=useState<Book|null>(null)
  const [importOpen,setImportOpen]=useState(false),[scan,setScan]=useState<Scan|null>(null),[selectedKeys,setSelectedKeys]=useState<Set<string>>(new Set())
  const [sharedStatus,setSharedStatus]=useState<SharedBookStatus>('unavailable'),[scanPermission,setScanPermission]=useState(false)
  const [deviceScan,setDeviceScan]=useState(false),[scanQuery,setScanQuery]=useState(''),[scanLimit,setScanLimit]=useState(80)
  const scanRequest=useRef(0)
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
    if(!hasNativeBookFolder())return
    let active=true
    void sharedBookStatus().then(status=>{if(active)setSharedStatus(status)}).catch(()=>{})
    return ()=>{active=false;scanRequest.current++;void cancelSharedBooks().catch(()=>{})}
  },[])
  useOriginalShelfCovers(shelf,books,refresh,page==='library'&&!reading)
  useHardwareBackLayer(page!=='library'&&!reading,()=>{setPage('library');return true})
  useEffect(()=>{if(searchOpen&&page==='library')searchInput.current?.focus()},[page,searchOpen])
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
  const resume=recent.filter(book=>book.progress<100).slice(0,3)
  const finished=books.filter(book=>book.progress===100).length
  const visible=(filter==='recent'?recent:filter==='favorites'?all.filter(b=>b.favorite):filter==='finished'?all.filter(b=>b.progress===100):all).filter(book=>{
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
    setScan(data);setScanQuery('');setScanLimit(80)
    setSelectedKeys(new Set(data.device?[]:data.files.filter(f=>f.available).map(f=>f.key)))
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
  const runDeviceScan=async()=>{
    setScanPermission(false);setImportOpen(false);setNotice('');setFailed([])
    const request=++scanRequest.current
    setDeviceScan(true);setPending('正在查找设备上的电子书…')
    try{
      const result=await scanSharedBooks()
      if(request!==scanRequest.current){
        if(result.selection)await forgetBookScan(result.selection).catch(()=>{})
        return
      }
      if(result.selection){
        setSharedStatus('ready')
        bindScan({files:result.entries??[],permit:result.selection,truncated:Boolean(result.truncated),device:true,scanMillis:result.scanMillis})
      }else if(result.denied||result.unavailable){
        setSharedStatus(result.denied?'permission':'unavailable')
        setNotice(result.denied?'未获得共享存储权限。仍可选取文件或扫描文件夹。':'此设备无法扫描全部共享存储。请选择文件或文件夹。')
      }
    }catch(err){if(request===scanRequest.current)setNotice(errorText(err))}
    finally{if(request===scanRequest.current){setDeviceScan(false);setPending('')}}
  }
  const cancelDeviceScan=()=>{
    scanRequest.current++;void cancelSharedBooks().catch(()=>{})
    setDeviceScan(false);setPending('');setNotice('已取消扫描。')
  }
  const closeScan=()=>{
    if(scan?.permit)void forgetBookScan(scan.permit).catch(()=>{})
    setScan(null)
  }
  const lowerScanQuery=scanQuery.trim().toLocaleLowerCase()
  const visibleScanFiles=scan?.files.filter(file=>!lowerScanQuery||(file.name+' '+file.path).toLocaleLowerCase().includes(lowerScanQuery))??[]
  const selectAllVisible=()=>{
    const available=visibleScanFiles.filter(file=>file.available)
    const all=available.every(file=>selectedKeys.has(file.key))
    setSelectedKeys(current=>{
      const next=new Set(current)
      for(const file of available)if(all)next.delete(file.key);else next.add(file.key)
      return next
    })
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
    }))).finally(()=>{if(captured.permit)void forgetBookScan(captured.permit).catch(()=>{})})
  }
  const showDetails=(book:Book)=>{setSelection(book);setBookTitle(book.title);setBookAuthor(book.author??'');setRemoving(false);setChanging(false);setEditingCover(false)}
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
  const readAnnotation=(book:Book,mark:Annotation)=>setReading({...book,place:{...mark.place,textOffset:mark.from??mark.place.textOffset}})
  const changePage=(next:View)=>{setPage(next);shelf.current?.scrollTo({top:0,behavior:'instant'})}
  const choosePdfCover=async(book:Book)=>{
    setLoadingCover(true)
    try{
      const cover=await pdfShelfCover(book)
      if(!cover){setNotice('前几页没有可用的封面画面。');return}
      await booksRepository.update(book.id,{cover,coverChecked:true,coverRevision:pdfCoverRevision,coverDesign:undefined});setSelection(null);await refresh()
    }catch{setNotice('暂时无法生成 PDF 原版封面。')}
    finally{setLoadingCover(false)}
  }
  const view=(kind:'grid'|'list')=>{
    setLayout(kind)
    try{localStorage.setItem('newsnook:ebook:view',kind)}catch{/* display choice is optional */}
  }

  return <section className="bk-shelf editorial-feed-scroll" ref={shelf} data-paper-theme={resolvedTheme} aria-label="书架">
    <div className="bk-shelf-inner">
      <header className="bk-shelf-head">
        <div className="bk-shelf-title">
          {onOpenNavigation?<button className="bk-icon" onClick={onOpenNavigation} aria-label="打开导航"><PanelLeft size={20}/></button>:
            onBack&&<button className="bk-icon" onClick={onBack} aria-label="退出书架"><ArrowLeft size={21}/></button>}
          <div className="bk-room-title"><p><i>FOLIO</i> <span aria-hidden>·</span> {books.length?books.length+' 本藏书':'私人书房'}</p><h1>{page==='notes'?'笔记':page==='history'?'阅历':'书架'}</h1></div>
        </div>
        <div className="bk-room-actions">
          {page==='library'&&books.length>0&&<button className="bk-icon" aria-label="打开书架搜索" aria-expanded={searchOpen} onClick={()=>{if(searchOpen){setQuery('');setSearchOpen(false)}else setSearchOpen(true)}}>{searchOpen?<X size={17}/>:<Search size={17}/>}</button>}
          <button className="bk-icon" aria-label={resolvedTheme==='dark'?'切换日间主题':'切换夜间主题'} onClick={onToggleTheme}>{resolvedTheme==='dark'?<Moon size={17}/>:<Sun size={17}/>}</button>
          <button className="bk-shelf-import" type="button" disabled={Boolean(pending)} onClick={()=>setImportOpen(true)}><Plus size={17}/>导入</button>
        </div>
      </header>

      {!loaded&&<div className="bk-shelf-message" role="status">正在打开书架…</div>}
      {issue&&<div className="bk-shelf-message" role="alert"><p>{issue}</p><button className="bk-btn" onClick={()=>void refresh()}>重试</button></div>}
      {(pending||notice)&&<div role="status" className="bk-status">
        {pending&&<span className="bk-spinner" aria-hidden />}{pending||notice}
        {deviceScan&&<button type="button" className="bk-btn bk-scan-cancel" onClick={cancelDeviceScan}>取消扫描</button>}
        {!pending&&<button className="bk-icon" onClick={()=>{setNotice('');setFailed([])}} aria-label="关闭导入消息"><X size={16}/></button>}
      </div>}
      {failed.length>0&&<details className="bk-import-feedback"><summary>查看未导入的文件</summary>
        {failed.map((f,i)=><p key={i}>{f.label}：{f.reason}</p>)}
      </details>}

      {page==='library'&&loaded&&!issue&&books.length===0&&<div className="bk-empty">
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

      {page==='notes'&&<NotesArchive books={books} visible={!reading} onRead={readAnnotation}/>}
      {page==='history'&&<section className="bk-history" aria-label="阅读记录">
        <div className="bk-history-summary"><div><span>{books.filter(book=>book.openedAt).length}</span><small>已翻阅</small></div><div><span>{finished}</span><small>已读完</small></div><div><span>{books.filter(book=>book.favorite).length}</span><small>已收藏</small></div></div>
        <h2>最近翻阅</h2>
        {!recent.length?<p className="bk-shelf-message">打开一本书，阅读记录会出现在这里。</p>:<div className="bk-history-rows">{recent.map(book=><button key={book.id} onClick={()=>setReading(book)}>
          <BookCover book={book}/><div><strong>{book.title}</strong><small>{book.author||book.format.toUpperCase()}</small></div><span>{book.progress===100?'已读完':book.progress+'%'}</span>
        </button>)}</div>}
      </section>}
      {page==='library'&&books.length>0&&<>
        {!searchOpen&&!query&&filter==='all'&&resume.length>0&&<section className="bk-resume" aria-label="继续阅读">
          <div className="bk-collection-title"><h2>案头在读</h2><span>最近翻阅</span></div>
          <div className="bk-resume-lane">
            {resume.map(book=><button key={book.id} className="bk-resume-button" onClick={()=>setReading(book)}>
              <BookCover book={book}/>
              <div><p className="bk-kicker">{book.format.toUpperCase()}</p><h3>{book.title}</h3>
                <p>{book.author||'接着读'}</p>
                <div className="bk-progress" aria-hidden><div style={{width:book.progress+'%'}}/></div>
                <small>已读 {book.progress}%</small>
              </div>
            </button>)}
          </div>
        </section>}

        <div className="bk-shelf-tools">
          <div className="bk-shelf-filter" role="group" aria-label="书架筛选">
            {filters.map(([key,label,Icon])=><button key={key} aria-pressed={key===filter} onClick={()=>setFilter(key)}><Icon size={15}/>{label}</button>)}
          </div>
          {searchOpen&&<div className="bk-search-row"><BookSearchField inputRef={searchInput} label="搜索书架" placeholder="搜索书名或作者" value={query} onChange={setQuery}/></div>}
          <div className="bk-count"><span>{visible.length} 本</span><button className="bk-shelf-sort" aria-haspopup="dialog" aria-label={'书架排序：'+(sort==='recent'?'最近阅读':'按书名')} onClick={()=>setSortOpen(true)}>
            {sort==='recent'?'最近阅读':'按书名'}<svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </button><div className="bk-layout-picker" role="group" aria-label="书架布局"><button aria-pressed={layout==='grid'} onClick={()=>view('grid')} aria-label="切换为书墙"><Grid2X2 size={16}/></button><button aria-pressed={layout==='list'} onClick={()=>view('list')} aria-label="切换为列表"><List size={17}/></button></div></div>
        </div>
        {!visible.length&&<div className="bk-shelf-message"><p>{query?'没有匹配的图书':filter==='favorites'?'还没有收藏的图书':filter==='finished'?'还没有读完的图书':'还没有阅读记录'}</p>{query&&<button className="bk-btn" onClick={()=>setQuery('')}>清除搜索</button>}</div>}
        <div className={'bk-book-grid '+(layout==='list'?'bk-book-list':'')}>
          {visible.map(book=><article key={book.id} className="bk-book" data-book-id={book.id}>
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
    <nav className="bk-library-dock" aria-label="书房导航">{([['library','书架',BookOpen],['notes','笔记',NotebookPen],['history','阅历',Clock3]] as const).map(([id,label,Icon])=>
      <button key={id} aria-current={id===page?'page':undefined} onClick={()=>changePage(id)}><Icon size={18}/><span>{label}</span></button>)}</nav>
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
      {sharedStatus!=='unavailable'&&<button className="bk-list-row bk-picker" onClick={()=>{
        setImportOpen(false)
        // Native rechecks the permission because it may have changed in Android Settings.
        void sharedBookStatus().then(status=>{
          if(status==='ready')void runDeviceScan()
          else if(status==='permission')setScanPermission(true)
          else {setSharedStatus(status);setNotice('此设备可使用系统文件选择器或按文件夹扫描。')}
        }).catch(()=>setNotice('暂时无法打开设备扫描。'))
      }}><ScanSearch size={20}/><span>全盘扫描<small>查找设备共享存储中的电子书</small></span></button>}
      <p className="bk-muted">支持 EPUB、PDF、TXT 和 Markdown。所有图书保存在本机。</p>
    </BookPanel>}
    {scanPermission&&<BookPanel title="在设备上查找电子书" onClose={()=>setScanPermission(false)}>
      <div className="bk-scan-permission"><ScanSearch size={26} aria-hidden="true"/><div><h3>授权访问共享存储</h3><p>扫描 PDF、EPUB、TXT 和 Markdown 的文件名与路径。选中并确认后才会读取原文件，全程在本机运行。</p></div></div>
      <div className="bk-form-actions">
        <button className="bk-btn bk-primary" onClick={()=>void runDeviceScan()}>前往系统授权</button>
        <button className="bk-btn" onClick={()=>{setScanPermission(false);void chooseFolder()}}>改为选择文件夹</button>
      </div>
    </BookPanel>}
    {scan&&<BookPanel title="选择要导入的图书" onClose={closeScan}>
      {scan.files.length>8&&<BookSearchField label="筛选扫描结果" placeholder="按书名或文件夹筛选" value={scanQuery} onChange={value=>{setScanQuery(value);setScanLimit(80)}}/>}
      <div className="bk-scan-top" data-scan-millis={scan.scanMillis}><p>找到 {scan.files.length} 个文件{lowerScanQuery?' · 匹配 '+visibleScanFiles.length+' 个':''}，已选 {selectedKeys.size} 个。</p>
        {visibleScanFiles.some(file=>file.available)&&<button className="bk-btn" onClick={selectAllVisible}>{visibleScanFiles.filter(file=>file.available).every(file=>selectedKeys.has(file.key))?'取消全选':'全选'}</button>}
      </div>
      {scan.truncated&&<p className="bk-muted">已达到单次搜索上限。可继续选择更小的子文件夹。</p>}
      {!scan.files.length&&<p className="bk-muted">{scan.device?'在可访问的共享存储中未找到电子书。也可尝试系统文件选择器。':'此目录没有支持的电子书。可以试试另一个目录。'}</p>}
      {lowerScanQuery&&!visibleScanFiles.length&&<p className="bk-muted">没有匹配的文件。</p>}
      <div className="bk-scan-list">{visibleScanFiles.slice(0,scanLimit).map(f=><label key={f.key}>
        <input type="checkbox" checked={selectedKeys.has(f.key)} disabled={!f.available} onChange={e=>{
          const next=new Set(selectedKeys);if(e.target.checked)next.add(f.key);else next.delete(f.key);setSelectedKeys(next)
        }}/><span>{f.name}<small>{f.available?f.path||'所选文件夹':f.bytes?'文件过大或暂不可读':'空文件或大小未知'}</small></span>
      </label>)}{visibleScanFiles.length>scanLimit&&<button className="bk-btn" onClick={()=>setScanLimit(limit=>limit+80)}>显示更多文件</button>}</div>
      <button className="bk-btn bk-primary" disabled={!selectedKeys.size} onClick={scanImport}>导入所选图书</button>
    </BookPanel>}
    {selection&&<BookPanel title={editingCover?'封面设计':selection.title} className={editingCover?'bk-cover-panel':''} onClose={()=>setSelection(null)}>
      {editingCover?<>
        <div className="bk-cover-options">{coverDesigns.map(design=><button key={design.id} type="button" aria-pressed={selection.coverDesign===design.id} onClick={()=>{
          void booksRepository.update(selection.id,{coverDesign:design.id}).then(()=>{setSelection(null);return refresh()}).catch(()=>setNotice('封面暂时无法保存。'))
        }}><BookCover book={selection} design={design.id}/><span>{design.name}{selection.coverDesign===design.id&&<Check size={14}/>}</span></button>)}</div>
        {selection.format==='pdf'&&<button className="bk-list-row" disabled={loadingCover} onClick={()=>void choosePdfCover(selection)}><span>{loadingCover?'正在读取首页…':'使用 PDF 原版封面'}</span><Image size={17}/></button>}
        {notice&&<p role="status" className="bk-muted">{notice}</p>}
      </>:removing? <div className="bk-form"><p>移除这本书及其本机书签、笔记和进度？原文件保留。</p><div className="bk-form-actions"><button className="bk-btn" onClick={()=>setRemoving(false)}>取消</button><button className="bk-btn bk-primary" onClick={()=>void removeBook()}>确认移除</button></div></div>
        :changing? <div className="bk-form"><label>书名<input className="bk-field" data-field-focus="border" value={bookTitle} maxLength={180} onChange={e=>setBookTitle(e.target.value)}/></label><label>作者<input className="bk-field" data-field-focus="border" value={bookAuthor} maxLength={160} onChange={e=>setBookAuthor(e.target.value)}/></label><button className="bk-btn bk-primary" disabled={!bookTitle.trim()} onClick={()=>void applyDetails()}>保存信息</button></div>
        :<div className="bk-form">
          <button className="bk-list-row" onClick={()=>void toggleFavorite(selection)}>{selection.favorite?'取消收藏':'加入收藏'}<Star size={16}/></button>
          <button className="bk-list-row" onClick={()=>setChanging(true)}>编辑书名与作者</button>
          <button className="bk-list-row" onClick={()=>{setNotice('');setEditingCover(true)}}>更换封面样式<Image size={16}/></button>
          <button className="bk-list-row" onClick={()=>setRemoving(true)}>从书架移除</button>
        </div>}
    </BookPanel>}
    {reading&&<Suspense fallback={<div className="bk-reader-pending" role="status">正在打开图书…</div>}>
      <BookReader key={reading.id} book={reading} translationPrefs={translationPrefs} resolvedTheme={resolvedTheme} onTranslationSettings={()=>{setReading(null);onTranslationSettings(reading.id)}} onClose={()=>{setReading(null);void refresh()}}/>
    </Suspense>}
  </section>
}
