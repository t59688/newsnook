import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type PointerEvent } from 'react'
import { ArrowLeft, ArrowUpDown, BookOpen, BookmarkCheck, Check, CheckSquare, Clock3, FolderOpen, FolderPlus, Grid2X2, Image, List, Moon, MoreHorizontal, NotebookPen, PanelLeft, PenLine, Plus, ScanSearch, Search, Star, Sun, Trash2, Upload, X } from 'lucide-react'

import { BookPanel } from './BookPanel'
import { BookSearchField } from './BookSearchField'
import { BookCover } from './BookCover'
import { NotesArchive } from './NotesArchive'
import { coverDesigns } from './libraryDesign'
import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import type { TranslationPrefs } from '../translation/types'
import type { ReadAloudPrefs } from '../readAloud/types'
import { booksRepository } from './repository'
import { importEbook } from './importBooks'
import { pdfCoverRevision, pdfShelfCover, useOriginalShelfCovers } from './shelfCovers'
import { forgetBookScan, hasNativeBookFolder, sharedBookStatus, type SharedBookStatus } from './nativeFiles'
import { FolioBookSignal, FolioReaderLoading } from './FolioLoading'
import { formatReadingDuration, loadReadingStats, summarizeReadingStats } from './readingStats'
import type { ScanImport } from './BookScanScreen'
import type { ScanSource } from './scanCatalog'
import type { Annotation, Book } from './model'
import './ebook.css'
import './folio.css'
import './folio-import.css'
import './folio-tools.css'

const BookReader=lazy(()=>import('./BookReader'))
const BookScanScreen=lazy(()=>import('./BookScanScreen').then(module=>({default:module.BookScanScreen})))
type Filter='all'|'recent'|'favorites'|'finished'|`shelf:${string}`
type View='library'|'notes'|'history'
type ImportJob = { label:string; run:()=>Promise<'duplicate'|'imported'> }
const filters:['all'|'recent'|'favorites'|'finished',string,typeof BookOpen][]=[['all','全部',BookOpen],['recent','最近',Clock3],['favorites','收藏',Star],['finished','已读完',BookmarkCheck]]
const errorText=(err:unknown)=>err instanceof Error?err.message:'操作未完成。'

export function BookShelf({onOpenNavigation,onBack,translationPrefs,onTranslationSettings,readAloudPrefs,onReadAloudPrefsChange,onReadAloudSettings,resumeTranslationBook,onConsumeResume,resolvedTheme,onToggleTheme}:{
  onOpenNavigation?:()=>void;onBack?:()=>void;translationPrefs:TranslationPrefs;onTranslationSettings:(id:string)=>void;
  readAloudPrefs?:ReadAloudPrefs;onReadAloudPrefsChange?:(next:ReadAloudPrefs)=>void;onReadAloudSettings?:(id:string)=>void;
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
  const [importOpen,setImportOpen]=useState(false),[scanSource,setScanSource]=useState<ScanSource|null>(null)
  const [sharedStatus,setSharedStatus]=useState<SharedBookStatus>('unavailable')
  const [browserFolder,setBrowserFolder]=useState<File[]>()
  const [pending,setPending]=useState(''),[notice,setNotice]=useState(''),[failed,setFailed]=useState<{label:string;reason:string}[]>([])
  const [removing,setRemoving]=useState(false),[changing,setChanging]=useState(false),[shelving,setShelving]=useState(false)
  const [bookTitle,setBookTitle]=useState(''),[bookAuthor,setBookAuthor]=useState(''),[shelfDraft,setShelfDraft]=useState('')
  const [batchMode,setBatchMode]=useState(false),[batchIds,setBatchIds]=useState<Set<string>>(()=>new Set()),[batchShelfOpen,setBatchShelfOpen]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null),folderInput=useRef<HTMLInputElement>(null)
  const operation=useRef(false)
  const longPress=useRef<{timer?:ReturnType<typeof setTimeout>;x:number;y:number;fired:boolean}>({x:0,y:0,fired:false})
  useEffect(()=>()=>{clearTimeout(longPress.current.timer)},[])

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
    return ()=>{active=false}
  },[])
  useOriginalShelfCovers(shelf,books,refresh,page==='library'&&!reading&&!scanSource)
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
  const customShelves=Array.from(new Set(books.map(b=>b.shelf?.trim()).filter((v):v is string=>Boolean(v)))).sort((a,b)=>a.localeCompare(b,'zh-Hans-CN'))
  const readingStats=page==='history'?summarizeReadingStats(loadReadingStats()):null
  const visible=(filter==='recent'?recent:filter==='favorites'?all.filter(b=>b.favorite):filter==='finished'?all.filter(b=>b.progress===100):filter.startsWith('shelf:')?all.filter(b=>(b.shelf?.trim()??'')===filter.slice(6)):all).filter(book=>{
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
  const scanWeb=(event:ChangeEvent<HTMLInputElement>)=>{
    const files=Array.from(event.currentTarget.files??[])
    event.currentTarget.value=''
    if(!files.length)return
    setBrowserFolder(files);setScanSource('folder')
  }
  const chooseBrowserFolder=()=>folderInput.current?.click()
  const chooseFolder=()=>{
    setImportOpen(false);setFailed([]);setNotice('')
    if(hasNativeBookFolder())setScanSource('folder')
    else chooseBrowserFolder()
  }
  const closeScan=()=>{setScanSource(null);setBrowserFolder(undefined)}
  const receiveScanImport=(jobs:ScanImport[],permit?:string)=>{
    closeScan()
    void importJobs(jobs).finally(()=>{if(permit)void forgetBookScan(permit).catch(()=>{})})
  }
  const showDetails=(book:Book)=>{setSelection(book);setBookTitle(book.title);setBookAuthor(book.author??'');setShelfDraft(book.shelf??'');setRemoving(false);setChanging(false);setEditingCover(false);setShelving(false)}
  const assignShelf=async(ids:readonly string[],shelfName:string)=>{
    const clean=shelfName.trim().slice(0,24)
    try{
      for(const id of ids)await booksRepository.update(id,{shelf:clean||undefined})
      setSelection(null);setBatchShelfOpen(false);setBatchIds(new Set());setBatchMode(false)
      await refresh()
      setNotice(clean?`已移入书单「${clean}」。`:'已移出书单。')
    }catch(err){setNotice(errorText(err))}
  }
  const removeBatch=async()=>{
    const ids=Array.from(batchIds)
    if(!ids.length)return
    try{
      for(const id of ids)await booksRepository.delete(id)
      setBatchIds(new Set());setBatchMode(false);await refresh()
      setNotice(`已从书架移除 ${ids.length} 本图书。`)
    }catch(err){setNotice(errorText(err))}
  }
  const toggleBatchBook=(id:string)=>setBatchIds(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next})
  const clearLongPress=()=>{clearTimeout(longPress.current.timer);longPress.current.timer=undefined}
  const bookCardEvents=(book:Book)=>({
    onPointerDown:(event:PointerEvent<HTMLButtonElement>)=>{
      if(!event.isPrimary||event.button!==0)return
      clearLongPress()
      longPress.current={x:event.clientX,y:event.clientY,fired:false,timer:setTimeout(()=>{
        longPress.current.timer=undefined
        longPress.current.fired=true
        window.getSelection()?.removeAllRanges()
        try{navigator.vibrate?.(12)}catch{/* haptic feedback is optional */}
        showDetails(book)
      },460)}
    },
    onPointerMove:(event:PointerEvent<HTMLButtonElement>)=>{
      if(!longPress.current.timer)return
      if(Math.hypot(event.clientX-longPress.current.x,event.clientY-longPress.current.y)>10)clearLongPress()
    },
    onPointerUp:clearLongPress,
    onPointerCancel:clearLongPress,
    onPointerLeave:clearLongPress,
    onContextMenu:(event:MouseEvent<HTMLButtonElement>)=>{
      event.preventDefault()
      clearLongPress()
      showDetails(book)
    },
    onClick:()=>{
      if(longPress.current.fired){longPress.current.fired=false;return}
      setReading(book)
    },
  })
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
          <div className="bk-room-title"><p>{books.length?books.length+' 本藏书':'私人书房'}</p><h1>{page==='notes'?'笔记':page==='history'?'阅历':'书架'}</h1></div>
        </div>
        <div className="bk-room-actions">
          {page==='library'&&books.length>0&&<button className="bk-icon" aria-label="打开书架搜索" aria-expanded={searchOpen} onClick={()=>{if(searchOpen){setQuery('');setSearchOpen(false)}else setSearchOpen(true)}}>{searchOpen?<X size={17}/>:<Search size={17}/>}</button>}
          <button className="bk-icon" aria-label={resolvedTheme==='dark'?'切换日间主题':'切换夜间主题'} onClick={onToggleTheme}>{resolvedTheme==='dark'?<Moon size={17}/>:<Sun size={17}/>}</button>
          <button className="bk-shelf-import" type="button" disabled={Boolean(pending)} onClick={()=>setImportOpen(true)}><Plus size={15}/>导入</button>
        </div>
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

      {page==='library'&&loaded&&!issue&&books.length===0&&<div className="bk-empty">
        <div className="bk-booktrip" aria-hidden>
          <div><b>卷</b><span>EPUB</span></div><div><b>阅</b><span>PDF</span></div><div><b>札</b><span>TXT · MD</span></div>
        </div>
        <p className="bk-kicker">私人书库 · 离线阅读</p>
        <h2>把想读的书放在这里</h2>
        <p>EPUB、PDF、TXT 与 Markdown。阅读进度、摘录和书签随书保存在本机。</p>
        <div className="bk-empty-actions">
          <button className="bk-btn bk-primary" disabled={Boolean(pending)} onClick={()=>fileInput.current?.click()}><Upload size={17}/> 选取文件</button>
          <button className="bk-btn" disabled={Boolean(pending)} onClick={chooseFolder}><FolderOpen size={17}/> 扫描文件夹</button>
        </div>
      </div>}

      {page==='notes'&&<NotesArchive books={books} visible={!reading} onRead={readAnnotation}/>}
      {page==='history'&&<section className="bk-history" aria-label="阅读记录">
        {readingStats&&<div className="bk-history-stats">
          <div className="bk-history-summary">
            <div><span>{formatReadingDuration(readingStats.todaySeconds)}</span><small>今日阅读</small></div>
            <div><span>{formatReadingDuration(readingStats.totalSeconds)}</span><small>累计时长</small></div>
            <div><span>{readingStats.streakDays} 天</span><small>连续阅读</small></div>
          </div>
          <div className="bk-history-chart" aria-label="近 7 日阅读趋势">
            <div className="bk-history-chart-head"><span>近 7 日阅读</span><small>分钟</small></div>
            <div className="bk-history-bars">
              {readingStats.week.map(day=>{
                const mins=Math.round(day.seconds/60)
                const pct=day.seconds>0?Math.max(10,Math.round(day.seconds/readingStats.maxWeekSeconds*100)):4
                return <div key={day.key} className="bk-history-bar-col" data-today={day.isToday||undefined}>
                  <small>{mins>0?mins:''}</small>
                  <div className="bk-history-bar-track"><span style={{height:pct+'%'}}/></div>
                  <b>{day.label}</b>
                </div>
              })}
            </div>
          </div>
        </div>}
        <div className="bk-history-summary"><div><span>{books.filter(book=>book.openedAt).length}</span><small>已翻阅</small></div><div><span>{finished}</span><small>已读完</small></div><div><span>{books.filter(book=>book.favorite).length}</span><small>已收藏</small></div></div>
        <h2>最近翻阅</h2>
        {!recent.length?<p className="bk-shelf-message">打开一本书，阅读记录会出现在这里。</p>:<div className="bk-history-rows">{recent.map(book=><button key={book.id} {...bookCardEvents(book)}>
          <BookCover book={book}/><div><strong>{book.title}</strong><small>{book.author||book.format.toUpperCase()}</small></div><span>{book.progress===100?'已读完':book.progress+'%'}</span>
        </button>)}</div>}
      </section>}
      {page==='library'&&books.length>0&&<>
        {!searchOpen&&!query&&filter==='all'&&resume.length>0&&<section className="bk-resume" aria-label="继续阅读">
          <div className="bk-collection-title"><h2>案头在读</h2><span>最近翻阅</span></div>
          <div className="bk-resume-lane">
            {resume.map(book=><button key={book.id} className="bk-resume-button" {...bookCardEvents(book)}>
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
            {customShelves.map(name=>{
              const key=`shelf:${name}` as const
              return <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{name}</button>
            })}
          </div>
          {searchOpen&&<div className="bk-search-row"><BookSearchField inputRef={searchInput} label="搜索书架" placeholder="搜索书名或作者" value={query} onChange={setQuery}/></div>}
          <div className="bk-count">
            <span>{visible.length} 本</span>
            <button type="button" className={'bk-shelf-sort '+(batchMode?'bk-on':'')} aria-pressed={batchMode} onClick={()=>{setBatchMode(m=>!m);setBatchIds(new Set())}}>
              <CheckSquare size={14}/>{batchMode?'取消管理':'管理'}
            </button>
            <button className="bk-shelf-sort" aria-haspopup="dialog" aria-label={'书架排序：'+(sort==='recent'?'最近阅读':'按书名')} onClick={()=>setSortOpen(true)}>
              {sort==='recent'?'最近阅读':'按书名'}<svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
            </button>
            <div className="bk-layout-picker" role="group" aria-label="书架布局"><button aria-pressed={layout==='grid'} onClick={()=>view('grid')} aria-label="切换为书墙"><Grid2X2 size={16}/></button><button aria-pressed={layout==='list'} onClick={()=>view('list')} aria-label="切换为列表"><List size={17}/></button></div>
          </div>
        </div>
        {!visible.length&&<div className="bk-shelf-message"><p>{query?'没有匹配的图书':filter==='favorites'?'还没有收藏的图书':filter==='finished'?'还没有读完的图书':'还没有阅读记录'}</p>{query&&<button className="bk-btn" onClick={()=>setQuery('')}>清除搜索</button>}</div>}
        <div className={'bk-book-grid '+(layout==='list'?'bk-book-list':'')}>
          {visible.map(book=>{
            const picked=batchIds.has(book.id)
            return <article key={book.id} className="bk-book" data-book-id={book.id} data-batch-selected={batchMode&&picked?true:undefined}>
            <button className="bk-book-open" {...(batchMode?{onClick:()=>toggleBatchBook(book.id)}:bookCardEvents(book))} aria-label={(batchMode?(picked?'取消选中 ':'选中 '):'阅读 ')+book.title}>
              <BookCover book={book}/>
              {batchMode&&<span className="bk-batch-check" data-checked={picked||undefined} aria-hidden>{picked&&<Check size={14} strokeWidth={2.6}/>}</span>}
              <div className="bk-book-caption"><h2 title={book.title}>{book.title}</h2>
                {book.author&&<p title={book.author}>{book.author}</p>}
                <span>{book.format.toUpperCase()}{book.shelf&&<> · {book.shelf}</>} {book.openedAt&&<>· {book.progress===100?'已读完':book.progress+'%'}</>}</span>
              </div>
            </button>
            {!batchMode&&<button className="bk-book-more bk-icon" onClick={()=>showDetails(book)} aria-label={book.title+' 的选项'}>{book.favorite?<Star size={17} fill="currentColor"/>:<MoreHorizontal size={18}/>}</button>}
          </article>})}
        </div>
      </>}
    </div>
    {batchMode&&page==='library'?<div className="bk-batch-bar" role="region" aria-label="批量管理书架">
      <button type="button" onClick={()=>setBatchIds(batchIds.size===visible.length?new Set():new Set(visible.map(b=>b.id)))}>
        {batchIds.size===visible.length&&visible.length>0?'取消全选':'全选'}
      </button>
      <button type="button" disabled={!batchIds.size} onClick={()=>{setShelfDraft('');setBatchShelfOpen(true)}}>
        <FolderPlus size={15}/>移入书单
      </button>
      <button type="button" className="bk-batch-danger" disabled={!batchIds.size} onClick={()=>void removeBatch()}>
        <Trash2 size={15}/>移除{batchIds.size>0?` (${batchIds.size})`:''}
      </button>
      <button type="button" onClick={()=>{setBatchMode(false);setBatchIds(new Set())}}>完成</button>
    </div>:<nav className="bk-library-dock" aria-label="书房导航">{([['library','书架',BookOpen],['notes','笔记',NotebookPen],['history','阅历',Clock3]] as const).map(([id,label,Icon])=>
      <button key={id} aria-current={id===page?'page':undefined} onClick={()=>changePage(id)}><Icon size={18}/><span>{label}</span></button>)}</nav>}
    <input className="bk-sr" tabIndex={-1} ref={fileInput} type="file" multiple accept=".epub,.pdf,.txt,.md,.markdown,application/epub+zip,application/pdf,text/plain,text/markdown" onChange={importSelection}/>
    <input className="bk-sr" tabIndex={-1} ref={folderInput} type="file" multiple onChange={scanWeb}/>
    {sortOpen&&<BookPanel title="书架排序" leading={<ArrowUpDown size={19}/>} onClose={()=>setSortOpen(false)}>
      {([['recent','最近阅读','未打开的书按导入时间排序'],['title','按书名','按书名排列']] as const).map(([key,label,hint])=>
        <button key={key} className={'bk-list-row bk-sort-option '+(sort===key?'bk-on':'')} aria-pressed={sort===key} onClick={()=>{setSort(key);setSortOpen(false)}}>
          <span>{label}<small>{hint}</small></span><span className="bk-sort-dot" aria-hidden />
        </button>)}
    </BookPanel>}
    {importOpen&&<BookPanel title="把书放进书架" leading={<Plus size={19}/>} onClose={()=>setImportOpen(false)}>
      <button className="bk-list-row bk-picker" onClick={()=>{setImportOpen(false);fileInput.current?.click()}}><Upload size={20}/><span>选取文件<small>可一次导入多本</small></span></button>
      <button className="bk-list-row bk-picker" onClick={chooseFolder}><FolderOpen size={20}/><span>扫描文件夹<small>查找授权文件夹及子目录</small></span></button>
      {sharedStatus!=='unavailable'&&<button className="bk-list-row bk-picker" onClick={()=>{setImportOpen(false);setScanSource('device')}}><ScanSearch size={20}/><span>全盘扫描<small>查找设备共享存储中的电子书</small></span></button>}
      <p className="bk-muted">支持 EPUB、PDF、TXT 和 Markdown。所有图书保存在本机。</p>
    </BookPanel>}
    {scanSource&&<Suspense fallback={<div className="bk-reader-pending" role="status" aria-label="正在打开扫描">
      <button className="bk-loading-back bk-icon" aria-label="返回书架" onClick={closeScan}><ArrowLeft size={21}/></button>
      <FolioBookSignal scan/>
    </div>}>
      <BookScanScreen key={scanSource} source={scanSource} browserFiles={browserFolder} onChooseBrowserFolder={chooseBrowserFolder}
        onClose={closeScan} onPickFolder={chooseFolder} onImport={receiveScanImport}/>
    </Suspense>}
    {batchShelfOpen&&<BookPanel title="批量移入书单" leading={<FolderPlus size={19}/>} detail={`已选 ${batchIds.size} 本`} onClose={()=>setBatchShelfOpen(false)}>
      <div className="bk-form">
        {customShelves.length>0&&<div className="bk-shelf-chips">{customShelves.map(name=>
          <button key={name} type="button" className="bk-btn" onClick={()=>void assignShelf(Array.from(batchIds),name)}>{name}</button>)}
        </div>}
        <label>新建或输入书单名<input className="bk-field" data-field-focus="border" placeholder="如：文学、技术、精选" maxLength={24} value={shelfDraft} onChange={e=>setShelfDraft(e.target.value)}/></label>
        <div className="bk-form-actions">
          <button type="button" className="bk-btn bk-primary" disabled={!shelfDraft.trim()} onClick={()=>void assignShelf(Array.from(batchIds),shelfDraft)}>移入此书单</button>
          <button type="button" className="bk-btn" onClick={()=>void assignShelf(Array.from(batchIds),'')}>移出书单</button>
        </div>
      </div>
    </BookPanel>}
    {selection&&<BookPanel title={editingCover?'封面设计':shelving?'移入书单':selection.title} className={editingCover?'bk-cover-panel':''}
      leading={editingCover?<Image size={19}/>:shelving?<FolderPlus size={19}/>:removing?<Trash2 size={19}/>:changing?<PenLine size={19}/>:<BookOpen size={19}/>}
      detail={editingCover||shelving?selection.title:(selection.author||selection.format.toUpperCase())} onClose={()=>setSelection(null)}>
      {editingCover?<>
        <div className="bk-cover-options">{coverDesigns.map(design=><button key={design.id} type="button" aria-pressed={selection.coverDesign===design.id} onClick={()=>{
          void booksRepository.update(selection.id,{coverDesign:design.id}).then(()=>{setSelection(null);return refresh()}).catch(()=>setNotice('封面暂时无法保存。'))
        }}><BookCover book={selection} design={design.id}/><span>{design.name}{selection.coverDesign===design.id&&<Check size={14}/>}</span></button>)}</div>
        {selection.format==='pdf'&&<button className="bk-list-row" disabled={loadingCover} onClick={()=>void choosePdfCover(selection)}><span>{loadingCover?'正在读取首页…':'使用 PDF 原版封面'}</span><Image size={17}/></button>}
        {notice&&<p role="status" className="bk-muted">{notice}</p>}
      </>:shelving?<div className="bk-form">
        {customShelves.length>0&&<div className="bk-shelf-chips">{customShelves.map(name=>
          <button key={name} type="button" className={'bk-btn '+(selection.shelf===name?'bk-primary':'')} onClick={()=>void assignShelf([selection.id],name)}>{name}</button>)}
        </div>}
        <label>新建或输入书单名<input className="bk-field" data-field-focus="border" placeholder="如：文学、技术、精选" maxLength={24} value={shelfDraft} onChange={e=>setShelfDraft(e.target.value)}/></label>
        <div className="bk-form-actions">
          <button type="button" className="bk-btn bk-primary" disabled={!shelfDraft.trim()} onClick={()=>void assignShelf([selection.id],shelfDraft)}>保存书单</button>
          {selection.shelf&&<button type="button" className="bk-btn" onClick={()=>void assignShelf([selection.id],'')}>移出书单</button>}
        </div>
      </div>:removing? <div className="bk-form"><p>移除这本书及其本机书签、笔记和进度？原文件保留。</p><div className="bk-form-actions"><button className="bk-btn" onClick={()=>setRemoving(false)}>取消</button><button className="bk-btn bk-danger" onClick={()=>void removeBook()}>确认移除</button></div></div>
        :changing? <div className="bk-form"><label>书名<input className="bk-field" data-field-focus="border" value={bookTitle} maxLength={180} onChange={e=>setBookTitle(e.target.value)}/></label><label>作者<input className="bk-field" data-field-focus="border" value={bookAuthor} maxLength={160} onChange={e=>setBookAuthor(e.target.value)}/></label><button className="bk-btn bk-primary" disabled={!bookTitle.trim()} onClick={()=>void applyDetails()}>保存信息</button></div>
        :<div className="bk-menu-group">
          <button className="bk-list-row" onClick={()=>void toggleFavorite(selection)}>{selection.favorite?'取消收藏':'加入收藏'}<Star size={16} fill={selection.favorite?'currentColor':'none'}/></button>
          <button className="bk-list-row" onClick={()=>setShelving(true)}><span>移入书单{selection.shelf&&<small> · {selection.shelf}</small>}</span><FolderPlus size={16}/></button>
          <button className="bk-list-row" onClick={()=>setChanging(true)}>编辑书名与作者<PenLine size={16}/></button>
          <button className="bk-list-row" onClick={()=>{setNotice('');setEditingCover(true)}}>更换封面样式<Image size={16}/></button>
          <button className="bk-list-row bk-row-danger" onClick={()=>setRemoving(true)}>从书架移除<Trash2 size={16}/></button>
        </div>}
    </BookPanel>}
    {reading&&<Suspense fallback={<div className="bk-reader-pending">
      <button className="bk-loading-back bk-icon" aria-label="返回书架" onClick={()=>setReading(null)}><ArrowLeft size={21}/></button>
      <FolioReaderLoading title={reading.title} format={reading.format}/>
    </div>}>
      <BookReader key={reading.id} book={reading} translationPrefs={translationPrefs} onTranslationSettings={()=>{setReading(null);onTranslationSettings(reading.id)}}
        readAloudPrefs={readAloudPrefs} onReadAloudPrefsChange={onReadAloudPrefsChange}
        onReadAloudSettings={onReadAloudSettings?()=>{setReading(null);onReadAloudSettings(reading.id)}:undefined}
        onClose={()=>{setReading(null);void refresh()}}/>
    </Suspense>}
  </section>
}
