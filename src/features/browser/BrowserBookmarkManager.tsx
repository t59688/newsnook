import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Bookmark, Check, CheckSquare, ChevronRight, Folder, FolderInput, FolderTree,
  ClipboardList, FolderPlus, ListChecks, MoreHorizontal, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, X,
} from 'lucide-react'
import {
  BrowserEmptyState, BrowserIconButton, BrowserPageHeader, BrowserSheet, BrowserSiteIcon, BrowserStatusBanner,
} from './BrowserPrimitives'
import { browserHostLabel } from './browserPreferences'
import { advancePrivateBookmarkTap, EMPTY_PRIVATE_BOOKMARK_TAP, type BookmarkScope, type PrivateBookmarkTap } from './browserBookmarks'
import {
  addBookmark, addBulkBookmarks, applyBookmarkTitleChanges, bookmarkFolderDescendants, bookmarkFolderOptions, bookmarkFolderPath, createBookmarkFolder,
  deleteBookmarkFolder, deleteBookmarks, editBookmark, moveBookmarkFolder, moveBookmarks,
  newBookmarkFolderId, renameBookmarkFolder, type BrowserBookmark, type BrowserBookmarkFolder,
  type BrowserBookmarkLibrary,
} from './browserBookmarkLibrary'

import { BrowserBookmarkBulkForm } from './BrowserBookmarkBulkForm'
import { parseBookmarkAddress } from './browserBookmarkInput'
import {
  applyBookmarkOrganization,
  planBookmarkOrganization,
  type BookmarkOrganizeMode,
} from './browserBookmarkOrganize'
import { readBookmarkTitle, refreshBookmarkTitles } from './browserBookmarkTitles'

type Confirm = {title:string; message:string; actionLabel?:string; confirm:()=>boolean; successMessage?:string}
type Dialog =
  | {type:'new-folder'}
  | {type:'rename-folder'; id:string}
  | {type:'move-folder'; id:string}
  | {type:'new-bookmark'}
  | {type:'edit-bookmark'; url:string}
  | {type:'move-bookmarks'; urls:string[]}
  | {type:'library-actions'}
  | {type:'organize'}
  | {type:'folder-actions'; id:string}
  | {type:'bookmark-actions'; url:string}

interface Props {
  normal: BrowserBookmarkLibrary
  privateLibrary: BrowserBookmarkLibrary
  privateMode: boolean
  readTitle?: typeof readBookmarkTitle
  onBack: () => void
  onOpen: (url:string) => void
  onChange: (scope:BookmarkScope, next:BrowserBookmarkLibrary) => boolean
  onClear: (scope:BookmarkScope) => void
  onConfirm: (config:Confirm) => void
  onRegisterBack?: (handler: () => boolean) => void
}

interface CollectionProps {
  scope: BookmarkScope
  library: BrowserBookmarkLibrary
  privateMode: boolean
  query: string
  onOpen: (url:string) => void
  onChange: (scope:BookmarkScope, next:BrowserBookmarkLibrary) => boolean
  onClear: (scope:BookmarkScope) => void
  onConfirm: (config:Confirm) => void
  registerBack: (handler:()=>boolean) => void
  onExitSearch: () => void
  readTitle: typeof readBookmarkTitle
}
function containsQuery(bookmark: BrowserBookmark, query: string): boolean {
  return bookmark.title.toLocaleLowerCase().includes(query) || bookmark.url.toLocaleLowerCase().includes(query)
}
function folderCount(library: BrowserBookmarkLibrary): Map<string,number> {
  const folderMap = new Map(library.folders.map(item => [item.id, item]))
  const counts = new Map<string, number>()
  for (const bookmark of library.bookmarks) {
    const visited = new Set<string>()
    let id = bookmark.folderId
    while (id && folderMap.has(id) && !visited.has(id)) {
      visited.add(id)
      counts.set(id,(counts.get(id) ?? 0)+1)
      id = folderMap.get(id)!.parentId
    }
  }
  return counts
}
function BookmarkCollection({
  scope, library, privateMode, query, onOpen, onChange, onClear, onConfirm, registerBack, onExitSearch, readTitle,
}: CollectionProps) {
  const isPrivate = scope === 'private'
  const [folderId, setFolderId] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [formError, setFormError] = useState('')
  const [bulk, setBulk] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [organizeMode, setOrganizeMode] = useState<BookmarkOrganizeMode>('site')
  const [organizeOnlyRoot, setOrganizeOnlyRoot] = useState(true)
  const [organizeMinTwo, setOrganizeMinTwo] = useState(true)
  const [success, setSuccess] = useState('')
  const [titleProgress, setTitleProgress] = useState<{ done: number; total: number } | null>(null)
  const [titleReceipt, setTitleReceipt] = useState<{ text: string; error?: boolean } | null>(null)
  const titleJob = useRef<AbortController | null>(null)
  const latestLibrary = useRef(library)
  // Results merge into the current library, not the snapshot from before the network request.
  useEffect(() => { latestLibrary.current = library }, [library])
  useEffect(() => () => {
    const job = titleJob.current
    titleJob.current = null
    job?.abort()
  }, [])
  const currentFolder = folderId && library.folders.some(folder => folder.id === folderId) ? folderId : null
  const hasQuery = query.length > 0
  const folderById = useMemo(() => new Map(library.folders.map(folder => [folder.id,folder])), [library.folders])
  const counts = useMemo(() => folderCount(library), [library])
  const visibleFolders = useMemo(() => library.folders.filter(folder => hasQuery
    ? folder.name.toLocaleLowerCase().includes(query) : folder.parentId === currentFolder)
    .sort((a,b) => a.name.localeCompare(b.name,'zh-CN')), [library.folders, hasQuery, query, currentFolder])
  const visibleBookmarks = useMemo(() => library.bookmarks.filter(bookmark => hasQuery
    ? containsQuery(bookmark,query) : bookmark.folderId === currentFolder), [library.bookmarks,hasQuery,query,currentFolder])
  const path = bookmarkFolderPath(library,currentFolder)
  const currentLabel = currentFolder ? folderById.get(currentFolder)?.name ?? '文件夹' : isPrivate ? '隐私书签' : '全部书签'
  const currentCount = hasQuery ? visibleBookmarks.length : currentFolder ? (counts.get(currentFolder) ?? 0) : library.bookmarks.length
  const destination = path.length ? path.map(folder => folder.name).join(' / ') : isPrivate ? '隐私书签根目录' : '书签根目录'
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const organizePlan = useMemo(() => {
    if (dialog?.type !== 'organize') return null
    return planBookmarkOrganization(library, {
      mode: organizeMode,
      parentId: currentFolder,
      onlyCurrentFolder: organizeOnlyRoot,
      minGroupSize: organizeMode === 'site' ? (organizeMinTwo ? 2 : 1) : 1,
    })
  }, [dialog?.type, library, organizeMode, currentFolder, organizeOnlyRoot, organizeMinTwo])

  useEffect(() => { setSelected([]); setSelecting(false) }, [query, currentFolder])
  useEffect(() => {
    const handleKey = (event:KeyboardEvent) => {
      if (event.key !== 'Escape' || !dialog) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setDialog(null)
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [dialog])
  useEffect(() => {
    registerBack(() => {
      if (dialog) {setDialog(null); return true}
      if (selecting) {setSelecting(false);setSelected([]);return true}
      if (hasQuery) {onExitSearch();return true}
      if (currentFolder) {setFolderId(folderById.get(currentFolder)?.parentId ?? null);return true}
      return false
    })
    return () => registerBack(() => false)
  }, [dialog, selecting, currentFolder, folderById, hasQuery, registerBack, onExitSearch])

  const openDialog = (next:Dialog) => {
    setFormError('')
    setSuccess('')
    if (next.type === 'new-bookmark') { setBulk(false); setBulkText('') }
    if (next.type === 'organize') { setOrganizeMode('site'); setOrganizeOnlyRoot(true); setOrganizeMinTwo(true) }
    setDialog(next)
    if (next.type === 'rename-folder' || next.type === 'folder-actions') {
      setName(folderById.get(next.id)?.name ?? '')
      setAddress('')
    } else if (next.type === 'edit-bookmark' || next.type === 'bookmark-actions') {
      const bookmark = library.bookmarks.find(item => item.url === next.url)
      setName(bookmark?.title ?? '')
      setAddress(bookmark?.url ?? '')
    } else {
      setName('')
      setAddress('')
    }
  }

  const commit = (next: BrowserBookmarkLibrary, after?:()=>void) => {
    if (onChange(scope, next)) {
      latestLibrary.current = next
      setDialog(null)
      setFormError('')
      after?.()
    } else setFormError('保存失败，请重试')
  }
  const submit = (event:FormEvent) => {
    event.preventDefault()
    if (!dialog) return
    try {
      if (dialog.type === 'new-folder') {
        commit(createBookmarkFolder(library,name,currentFolder,newBookmarkFolderId()))
      } else if (dialog.type === 'rename-folder') {
        commit(renameBookmarkFolder(library,dialog.id,name))
      } else if (dialog.type === 'new-bookmark') {
        const url = parseBookmarkAddress(address)?.url
        if (!url) throw new Error('请输入有效的 HTTP 或 HTTPS 网址')
        commit(addBookmark(library,name,url,currentFolder), () => {
          setSuccess('已添加 1 条书签')
          if (hasQuery) onExitSearch()
        })
      } else if (dialog.type === 'edit-bookmark') {
        const url = parseBookmarkAddress(address)?.url
        if (!url) throw new Error('请输入有效的 HTTP 或 HTTPS 网址')
        commit(editBookmark(library,dialog.url,name,url))
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '操作失败')
    }
  }
  const saveBulk = (readyCount: number, skippedCount: number) => {
    try {
      const next = addBulkBookmarks(library, bulkText, currentFolder)
      if (next === library) return
      commit(next, () => {
        setSuccess('已添加 ' + readyCount + ' 条书签' + (skippedCount ? ' · 跳过 ' + skippedCount + ' 条' : ''))
        if (hasQuery) onExitSearch()
      })
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '保存失败，请重试')
    }
  }
  const askDeleteBookmark = (urls: string[]) => onConfirm({
    title: urls.length === 1 ? '删除书签' : '批量删除书签',
    message: `确定删除选中的 ${urls.length} 个书签？删除后不可恢复。`,
    actionLabel: '确认删除',
    confirm: () => {
      const ok = onChange(scope, deleteBookmarks(library,urls))
      if (ok) {setSelected([]);setSelecting(false);setDialog(null)}
      return ok
    },
  })
  const askDeleteFolder = (folder:BrowserBookmarkFolder) => {
    const descendants = bookmarkFolderDescendants(library,folder.id)
    const included = library.bookmarks.filter(bookmark => !!bookmark.folderId && descendants.has(bookmark.folderId)).length
    onConfirm({
      title: '删除文件夹',
      message: `将删除「${folder.name}」及所有子文件夹，同时删除其中 ${included} 个书签。此操作不可恢复。`,
      actionLabel: '确认删除',
      confirm: () => {
        const ok = onChange(scope,deleteBookmarkFolder(library,folder.id))
        if (ok) {
          if (currentFolder && descendants.has(currentFolder)) setFolderId(null)
          setDialog(null)
        }
        return ok
      },
    })
  }
  const moveTo = (target: string | null) => {
    if (!dialog) return
    try {
      if (dialog.type === 'move-bookmarks') {
        commit(moveBookmarks(library,dialog.urls,target),()=>{setSelected([]);setSelecting(false)})
      } else if (dialog.type === 'move-folder') {
        commit(moveBookmarkFolder(library,dialog.id,target))
      }
    } catch (error) {setFormError(error instanceof Error ? error.message : '移动失败')}
  }
  const runTitleRefresh = async (items: BrowserBookmark[]) => {
    if (!items.length || titleJob.current) return
    const job = new AbortController()
    titleJob.current = job
    setTitleReceipt(null)
    setSuccess('')
    setDialog(null)
    setTitleProgress({ done: 0, total: items.length })
    try {
      const results = await refreshBookmarkTitles(items, (url, signal) => readTitle(url, signal), job.signal,
        (done, total) => { if (titleJob.current === job) setTitleProgress({ done, total }) })
      if (job.signal.aborted || titleJob.current !== job) return
      const current = latestLibrary.current
      const next = applyBookmarkTitleChanges(current, results)
      if (next !== current && !onChange(scope, next)) {
        setTitleReceipt({ text: '标题未保存，请重试。', error: true })
        return
      }
      latestLibrary.current = next
      const actual = next.bookmarks.reduce((count, bookmark, index) => count + Number(bookmark !== current.bookmarks[index]), 0)
      const unavailable = results.filter(item => item.status === 'unavailable').length
      const unchanged = results.length - actual - unavailable
      setTitleReceipt({ text: ['更新 ' + actual + ' 条', unchanged ? '保留 ' + unchanged + ' 条' : '',
        unavailable ? '未读取 ' + unavailable + ' 条' : ''].filter(Boolean).join(' · ') })
    } catch {
      if (titleJob.current === job) setTitleReceipt(job.signal.aborted
        ? { text: '已取消，标题保持不变。' }
        : { text: '无法刷新标题，请重试。', error: true })
    } finally {
      if (titleJob.current === job) { titleJob.current = null; setTitleProgress(null) }
    }
  }

  const askTitleRefresh = (urls: readonly string[], wholeLibrary = false) => {
    const targets = new Set(urls)
    const items = latestLibrary.current.bookmarks.filter(bookmark => targets.has(bookmark.url))
    if (!items.length || titleJob.current) return
    setDialog(null)
    if (items.length === 1 && !wholeLibrary && !isPrivate) {
      void runTitleRefresh(items)
      return
    }
    onConfirm({
      title: wholeLibrary ? '刷新全部书签标题' : '刷新书签标题',
      message: '访问 ' + items.length + ' 个书签对应的网站以读取最新标题。网址和文件夹保持不变，无法读取时保留原名。',
      actionLabel: '刷新标题',
      successMessage: '',
      confirm: () => { void runTitleRefresh(items); return true },
    })
  }
  const selectedVisible = visibleBookmarks.filter(bookmark => selectedSet.has(bookmark.url)).length
  const allSelected = visibleBookmarks.length > 0 && selectedVisible === visibleBookmarks.length
  return <div className={'browser-bookmark-collection'+(isPrivate?' browser-bookmark-private':'')} aria-label={isPrivate?'隐私书签':'普通书签'}>
    {isPrivate && <div className="browser-bookmark-private-heading"><ShieldCheck size={16} aria-hidden="true"/>隐私收藏</div>}
    {!hasQuery && currentFolder && <nav className="browser-bookmark-breadcrumb" aria-label={isPrivate ? '隐私书签目录' : '书签目录'}>
      <button type="button" onClick={() => setFolderId(null)}>{isPrivate ? '隐私书签' : '全部书签'}</button>
      {path.map(folder => <span key={folder.id} className="browser-bookmark-crumb">
        <ChevronRight size={13} aria-hidden="true"/>
        {folder.id === currentFolder ? <span aria-current="page">{folder.name}</span>
          : <button type="button" onClick={() => setFolderId(folder.id)}>{folder.name}</button>}
      </span>)}
    </nav>}
    <div className="browser-bookmark-toolbar">
      <div className="browser-bookmark-location">
        <h3>{hasQuery ? '搜索结果' : currentLabel}</h3>
        <p><span>{currentCount} 个书签</span>{visibleFolders.length > 0 && <><span>&nbsp;·&nbsp;</span><span>{visibleFolders.length} 个文件夹</span></>}</p>
      </div>
      <div className="browser-bookmark-toolbar-actions">
        {selecting ? <button type="button" className="browser-bookmark-done" onClick={() => { setSelecting(false); setSelected([]) }}>完成</button> : <>
          <BrowserIconButton label="新建文件夹" className="browser-bookmark-tool-icon" onClick={() => openDialog({type:'new-folder'})}><FolderPlus size={17} strokeWidth={1.75}/></BrowserIconButton>
          <BrowserIconButton label="多选" className="browser-bookmark-tool-icon" disabled={!visibleBookmarks.length} onClick={() => setSelecting(true)}><ListChecks size={17} strokeWidth={1.75}/></BrowserIconButton>
          {!currentFolder && !hasQuery && library.bookmarks.length > 0
            && <BrowserIconButton label={isPrivate ? '管理隐私书签' : '管理书签'} className="browser-bookmark-tool-icon" onClick={() => openDialog({type:'library-actions'})}><MoreHorizontal size={17} strokeWidth={1.85}/></BrowserIconButton>}
          <button type="button" className="browser-bookmark-add" aria-label="新建书签" onClick={() => openDialog({type:'new-bookmark'})}>
            <Plus size={15} strokeWidth={2.2} aria-hidden="true"/>添加
          </button>
        </>}
      </div>
    </div>
    {success && <p className="browser-bookmark-saved" role="status"><Check size={14} strokeWidth={2.4} aria-hidden="true"/>{success}</p>}
    {titleProgress && <div className="browser-title-refresh" role="group" aria-label="标题刷新进度">
      <div className="browser-title-refresh-top">
        <RefreshCw size={15} strokeWidth={1.9} className="browser-loading-icon" aria-hidden="true"/>
        <div className="browser-title-refresh-copy">
          <strong>刷新网页标题</strong>
          <span aria-live="polite">已检查 {titleProgress.done} / {titleProgress.total}</span>
        </div>
        <button type="button" className="browser-bookmark-refresh-cancel" onClick={() => titleJob.current?.abort()}>取消</button>
      </div>
      <div className="browser-title-refresh-track" role="progressbar" aria-label="网页标题检查"
        aria-valuemin={0} aria-valuemax={titleProgress.total} aria-valuenow={titleProgress.done}>
        <span style={{ width: (100 * titleProgress.done / titleProgress.total) + '%' }}/>
      </div>
    </div>}
    {titleReceipt && (titleReceipt.error ? <BrowserStatusBanner error>{titleReceipt.text}</BrowserStatusBanner>
      : <p className="browser-bookmark-saved" role="status"><Check size={14} strokeWidth={2.4} aria-hidden="true"/>{titleReceipt.text}</p>)}
    {selecting && <div className="browser-bookmark-selection" role="toolbar" aria-label="批量操作">
      <div className="browser-bookmark-selection-top">
        <button type="button" className="browser-bookmark-select-all" onClick={()=>setSelected(allSelected?[]:visibleBookmarks.map(item=>item.url))}>
          {allSelected?<CheckSquare size={15} strokeWidth={2}/>:<span className="browser-bookmark-checkbox" aria-hidden="true"/>}
          {allSelected?'取消全选':'全选当前列表'}
        </button>
        <span className="browser-bookmark-selection-count">已选 {selected.length} 项</span>
      </div>
      <div className="browser-bookmark-batch-actions">
        <button type="button" aria-label="刷新所选书签标题" disabled={!selected.length || Boolean(titleProgress)}
          onClick={() => askTitleRefresh(selected)}><RefreshCw size={14} strokeWidth={1.9}/>刷新标题</button>
        <button type="button" disabled={!selected.length} onClick={()=>openDialog({type:'move-bookmarks',urls:selected})}>
          <FolderInput size={14} strokeWidth={1.9}/>移动
        </button>
        <button type="button" className="is-danger" disabled={!selected.length} onClick={()=>askDeleteBookmark(selected)}>
          <Trash2 size={14} strokeWidth={1.9}/>删除
        </button>
      </div>
    </div>}
    {visibleFolders.length > 0 && <section className="browser-bookmark-folders" aria-label="文件夹">
      <h4 className="browser-bookmark-section-label">文件夹</h4>
      <div className="browser-bookmark-group">
      {visibleFolders.map(folder => <div className="browser-bookmark-folder-row" key={folder.id}>
        <button type="button" className="browser-bookmark-folder-open" onClick={() => { setFolderId(folder.id); setSelected([]); setSelecting(false); if (hasQuery) onExitSearch() }}
          aria-label={'打开文件夹：'+folder.name}>
          <span className="browser-bookmark-folder-icon"><Folder size={17} strokeWidth={1.75}/></span>
          <span className="browser-bookmark-folder-copy"><strong>{folder.name}</strong>
            {hasQuery && <small>{bookmarkFolderPath(library,folder.parentId).map(item=>item.name).join(' / ') || '根目录'}</small>}
          </span>
          {!hasQuery && <span className="browser-bookmark-folder-count" aria-hidden="true">{counts.get(folder.id) ?? 0}</span>}
          <ChevronRight size={15} strokeWidth={1.8} className="browser-bookmark-row-chevron" aria-hidden="true"/>
        </button>
        <BrowserIconButton label={'管理文件夹：'+folder.name} className="browser-bookmark-row-more" onClick={()=>openDialog({type:'folder-actions',id:folder.id})}>
          <MoreHorizontal size={17} strokeWidth={1.8}/></BrowserIconButton>
      </div>)}
      </div>
    </section>}
    {visibleBookmarks.length > 0 && <section className="browser-bookmark-bookmarks" aria-label="已收藏的书签">
      <h4 className="browser-bookmark-section-label">书签</h4>
      <ul className="browser-place-list browser-bookmark-items browser-bookmark-group">
      {visibleBookmarks.map(bookmark => {
        const host = browserHostLabel(bookmark.url) || bookmark.url
        const folderPath = hasQuery ? bookmarkFolderPath(library, bookmark.folderId).map(item => item.name).join(' / ') : ''
        const meta = folderPath ? `${folderPath} · ${host}` : host
        return <li key={bookmark.url} className={'browser-bookmark-item' + (selecting && selectedSet.has(bookmark.url) ? ' is-selected' : '')}>
          {selecting && <button type="button" className="browser-bookmark-select" aria-label={'选择：'+bookmark.title}
            aria-pressed={selectedSet.has(bookmark.url)} onClick={()=>setSelected(current => current.includes(bookmark.url)
              ? current.filter(item=>item!==bookmark.url) : [...current,bookmark.url])}>
            {selectedSet.has(bookmark.url)?<Check size={13} strokeWidth={2.7}/>:null}
          </button>}
          <button type="button" className="browser-place-open browser-bookmark-open"
            aria-label={'打开：'+bookmark.title} onClick={()=>selecting ? setSelected(current => current.includes(bookmark.url)
              ? current.filter(item=>item!==bookmark.url) : [...current,bookmark.url]) : onOpen(bookmark.url)}>
            <BrowserSiteIcon url={bookmark.url} name={bookmark.title} size="small" allowRemote={!privateMode && !isPrivate}/>
            <span className="browser-place-copy">
              <span className="browser-place-title">{bookmark.title}</span>
              <span className="browser-place-meta" title={bookmark.url}><span>{meta}</span></span>
            </span>
          </button>
          {!selecting && <BrowserIconButton label={'更多操作：'+bookmark.title} className="browser-bookmark-row-more"
            onClick={()=>openDialog({type:'bookmark-actions',url:bookmark.url})}><MoreHorizontal size={17} strokeWidth={1.8}/></BrowserIconButton>}
        </li>
      })}
      </ul>
    </section>}
    {!visibleBookmarks.length && !visibleFolders.length && <BrowserEmptyState icon={hasQuery?Search:Bookmark}
      title={hasQuery?'没有找到相关书签':'这里还没有书签'}
      description={hasQuery?'试试其他关键词':currentFolder?'可以把书签移动到这个文件夹':'从网页菜单添加书签，或在这里新建'}/>}
    {dialog && <BrowserSheet title={dialog.type === 'new-folder'?'新建文件夹':dialog.type === 'rename-folder'?'重命名文件夹':
      dialog.type === 'new-bookmark'?'新建书签':dialog.type === 'edit-bookmark'?'编辑书签':
      dialog.type === 'move-folder'?'移动文件夹':dialog.type === 'move-bookmarks'?'移动书签':
      dialog.type === 'organize'?'自动整理':
      dialog.type === 'library-actions'?'书签管理':'更多操作'} onClose={()=>setDialog(null)}>
      {formError && <BrowserStatusBanner error>{formError}</BrowserStatusBanner>}
      {dialog.type === 'new-bookmark' && <>
        <div className="browser-bookmark-target"><Folder size={16} aria-hidden="true"/>存入<span>{destination}</span></div>
        <div className="browser-bookmark-modes" role="group" aria-label="添加方式">
          <button type="button" aria-pressed={!bulk} onClick={() => { setBulk(false); setFormError('') }}>单个网址</button>
          <button type="button" aria-pressed={bulk} onClick={() => { setBulk(true); setFormError('') }}><ClipboardList size={16} aria-hidden="true"/>批量粘贴</button>
        </div>
        {bulk && <BrowserBookmarkBulkForm value={bulkText} library={library}
          onChange={value => { setBulkText(value); setFormError('') }} onSave={saveBulk} />}
      </>}
      {(dialog.type==='new-folder'||dialog.type==='rename-folder'||(dialog.type==='new-bookmark' && !bulk)||dialog.type==='edit-bookmark') &&
        <form className="browser-bookmark-form" onSubmit={submit}>
          <label htmlFor={'browser-bookmark-name-'+scope}>{dialog.type.includes('folder')?'文件夹名称':'书签名称'}</label>
          <input autoFocus data-field-focus id={'browser-bookmark-name-'+scope} aria-label={dialog.type.includes('folder')?'文件夹名称':'书签名称'}
            value={name} maxLength={dialog.type.includes('folder')?80:160} onChange={event=>setName(event.currentTarget.value)}
            placeholder={dialog.type.includes('folder')?'输入文件夹名称':'输入书签标题'}/>
          {(dialog.type==='new-bookmark'||dialog.type==='edit-bookmark') && <>
            <label htmlFor={'browser-bookmark-url-'+scope}>网址</label>
            <input data-field-focus id={'browser-bookmark-url-'+scope} aria-label="书签网址" inputMode="url" value={address}
              onChange={event=>setAddress(event.currentTarget.value)} placeholder="https://example.com" autoCapitalize="off" autoCorrect="off"/>
          </>}
          <button type="submit" className="browser-action-button browser-action-primary">保存</button>
        </form>}
      {dialog.type === 'organize' && organizePlan && <div className="browser-bookmark-organize">
        <div className="browser-bookmark-modes" role="group" aria-label="整理方式">
          <button type="button" aria-pressed={organizeMode === 'site'} onClick={() => setOrganizeMode('site')}>按网站归类</button>
          <button type="button" aria-pressed={organizeMode === 'category'} onClick={() => setOrganizeMode('category')}>按类型归类</button>
        </div>
        <div className="browser-bookmark-organize-options">
          <label className="browser-bookmark-option-row">
            <span>
              <strong>{currentFolder ? '仅整理当前文件夹' : '仅整理根目录书签'}</strong>
              <small>保留已有子文件夹中的分类结构</small>
            </span>
            <input type="checkbox" checked={organizeOnlyRoot} onChange={event => setOrganizeOnlyRoot(event.currentTarget.checked)}/>
          </label>
          {organizeMode === 'site' && <label className="browser-bookmark-option-row">
            <span>
              <strong>仅合并 2 条及以上同站</strong>
              <small>避免为单个书签新建过多文件夹</small>
            </span>
            <input type="checkbox" checked={organizeMinTwo} onChange={event => setOrganizeMinTwo(event.currentTarget.checked)}/>
          </label>}
        </div>
        <section className="browser-bookmark-preview browser-bookmark-organize-preview" aria-label="整理预览">
          <div className="browser-bookmark-preview-head">
            <FolderTree size={15} aria-hidden="true"/>
            <strong>整理预览</strong>
            <span role="status">
              {organizePlan.movedCount > 0
                ? `${organizePlan.movedCount} 条 → ${organizePlan.groups.length} 个文件夹`
                : '暂无可整理项'}
            </span>
          </div>
          {organizePlan.groups.length > 0 ? <ul>
            {organizePlan.groups.map(group => <li key={group.folderName} className="browser-bookmark-organize-row">
              <Folder size={14} aria-hidden="true"/>
              <span title={group.folderName}>{group.folderName}</span>
              <em className={group.isNew ? 'is-new' : ''}>{group.isNew ? '新建' : '已有'}</em>
              <small>{group.urls.length} 条</small>
            </li>)}
          </ul> : <p className="browser-bookmark-organize-empty">
            {organizeMode === 'site' && organizeMinTwo
              ? '当前范围内没有 2 条及以上同网站的书签，可尝试取消该限制或切换为「按类型归类」。'
              : '当前范围内的书签已在对应文件夹中，或暂未匹配到内置类型规则。'}
          </p>}
        </section>
        <button type="button" className="browser-action-button browser-action-primary browser-bookmark-organize-submit"
          disabled={organizePlan.movedCount === 0}
          onClick={() => {
            const next = applyBookmarkOrganization(library, organizePlan, currentFolder)
            if (next === library) return
            commit(next, () => {
              setSuccess(`已整理 ${organizePlan.movedCount} 条书签到 ${organizePlan.groups.length} 个文件夹` +
                (organizePlan.newFolderCount > 0 ? `（新建 ${organizePlan.newFolderCount} 个）` : ''))
            })
          }}>
          {organizePlan.movedCount > 0 ? `应用整理（${organizePlan.movedCount} 条）` : '应用整理'}
        </button>
      </div>}
      {dialog.type === 'library-actions' && <>
        <div className="browser-bookmark-sheet-summary">
          <span className="browser-bookmark-summary-icon"><Bookmark size={16} strokeWidth={1.8} aria-hidden="true"/></span>
          <div className="min-w-0 flex-1">
            <strong>{isPrivate ? '隐私书签库' : '普通书签库'}</strong>
            <small>{library.bookmarks.length} 个书签 · {library.folders.length} 个文件夹</small>
          </div>
        </div>
        <div className="browser-bookmark-action-list">
          <button type="button" aria-label="自动整理" onClick={() => openDialog({ type: 'organize' })}>
            <span className="browser-bookmark-action-icon is-accent"><FolderTree size={15} strokeWidth={1.9}/></span>
            <span className="browser-bookmark-action-copy">
              <strong>自动整理</strong>
              <small>按网站域名或类型归类到文件夹</small>
            </span>
            <ChevronRight size={15} className="browser-bookmark-action-arrow" aria-hidden="true"/>
          </button>
          <button type="button" aria-label="刷新全部标题" disabled={Boolean(titleProgress)} onClick={() => askTitleRefresh(library.bookmarks.map(item => item.url), true)}>
            <span className="browser-bookmark-action-icon"><RefreshCw size={15} strokeWidth={1.9}/></span>
            <span className="browser-bookmark-action-copy">
              <strong>刷新全部标题</strong>
              <small>访问站点并同步最新网页名称</small>
            </span>
            <ChevronRight size={15} className="browser-bookmark-action-arrow" aria-hidden="true"/>
          </button>
          <button type="button" aria-label={isPrivate ? '清空隐私书签' : '清空书签'} className="browser-bookmark-danger" onClick={() => { setDialog(null); onClear(scope) }}>
            <span className="browser-bookmark-action-icon is-danger"><Trash2 size={15} strokeWidth={1.9}/></span>
            <span className="browser-bookmark-action-copy">
              <strong>{isPrivate ? '清空隐私书签' : '清空书签'}</strong>
              <small>删除当前书签库中的所有内容</small>
            </span>
          </button>
        </div>
      </>}
      {(dialog.type==='folder-actions'||dialog.type==='bookmark-actions') && (() => {
        const targetFolder = dialog.type === 'folder-actions' ? folderById.get(dialog.id) : null
        const targetBookmark = dialog.type === 'bookmark-actions' ? library.bookmarks.find(item => item.url === dialog.url) : null
        return <>
          {(targetFolder || targetBookmark) && <div className="browser-bookmark-sheet-summary">
            {targetFolder
              ? <span className="browser-bookmark-summary-icon is-folder"><Folder size={16} strokeWidth={1.8} aria-hidden="true"/></span>
              : <BrowserSiteIcon url={targetBookmark!.url} name={targetBookmark!.title} size="small" allowRemote={!privateMode && !isPrivate}/>}
            <div className="min-w-0 flex-1">
              <strong>{targetFolder ? targetFolder.name : targetBookmark!.title}</strong>
              <small>{targetFolder ? `${counts.get(targetFolder.id) ?? 0} 个书签` : (browserHostLabel(targetBookmark!.url) || targetBookmark!.url)}</small>
            </div>
          </div>}
          <div className="browser-bookmark-action-list">
            {dialog.type === 'bookmark-actions' && <button type="button" disabled={Boolean(titleProgress)}
              onClick={() => askTitleRefresh([dialog.url])}>
              <span className="browser-bookmark-action-icon"><RefreshCw size={15} strokeWidth={1.9}/></span>
              <span className="browser-bookmark-action-copy"><strong>刷新标题</strong></span>
              <ChevronRight size={15} className="browser-bookmark-action-arrow" aria-hidden="true"/>
            </button>}
            <button type="button" onClick={()=>openDialog(dialog.type==='folder-actions'
              ? {type:'rename-folder',id:dialog.id}:{type:'edit-bookmark',url:dialog.url})}>
              <span className="browser-bookmark-action-icon"><Pencil size={15} strokeWidth={1.9}/></span>
              <span className="browser-bookmark-action-copy"><strong>{dialog.type==='folder-actions'?'重命名文件夹':'编辑名称和网址'}</strong></span>
              <ChevronRight size={15} className="browser-bookmark-action-arrow" aria-hidden="true"/>
            </button>
            <button type="button" onClick={()=>openDialog(dialog.type==='folder-actions'
              ? {type:'move-folder',id:dialog.id}:{type:'move-bookmarks',urls:[dialog.url]})}>
              <span className="browser-bookmark-action-icon"><FolderInput size={15} strokeWidth={1.9}/></span>
              <span className="browser-bookmark-action-copy"><strong>移动到文件夹</strong></span>
              <ChevronRight size={15} className="browser-bookmark-action-arrow" aria-hidden="true"/>
            </button>
            <button type="button" className="browser-bookmark-danger" onClick={()=>{
              if (dialog.type==='folder-actions') {
                const folder=folderById.get(dialog.id); if (folder) askDeleteFolder(folder)
              } else askDeleteBookmark([dialog.url])
            }}>
              <span className="browser-bookmark-action-icon is-danger"><Trash2 size={15} strokeWidth={1.9}/></span>
              <span className="browser-bookmark-action-copy"><strong>删除</strong></span>
            </button>
          </div>
        </>
      })()}
      {(dialog.type==='move-folder'||dialog.type==='move-bookmarks') && <div className="browser-bookmark-destinations">
        <p>选择目标文件夹</p>
        <div className="browser-bookmark-destinations-card">
          {bookmarkFolderOptions(library,dialog.type==='move-folder'?dialog.id:undefined).map(option=>
            <button type="button" key={option.id??'root'} onClick={()=>moveTo(option.id)}
              style={{paddingLeft: 12 + Math.min(option.depth, 8)*16}} aria-label={'移动到：'+option.label}>
              <span className="browser-bookmark-dest-icon"><Folder size={14} strokeWidth={1.8}/></span>
              <span>{option.label}</span>
              <ChevronRight size={14} aria-hidden="true"/>
            </button>)}
        </div>
      </div>}
    </BrowserSheet>}
  </div>
}

export function BrowserBookmarkManager({
  normal, privateLibrary, privateMode, onBack, onOpen, onChange, onClear, onConfirm, onRegisterBack, readTitle = readBookmarkTitle,
}: Props) {
  const [query,setQuery] = useState('')
  const exitSearch = useCallback(() => setQuery(''), [])
  const input = useRef<HTMLInputElement>(null)
  const [privateUnlocked,setPrivateUnlocked] = useState(false)
  const taps = useRef<PrivateBookmarkTap>(EMPTY_PRIVATE_BOOKMARK_TAP)
  const [scopeBacks] = useState(() => ({
    normal: (()=>false) as ()=>boolean,
    private: (()=>false) as ()=>boolean,
  }))
  useEffect(() => {
    onRegisterBack?.(() => scopeBacks.private() || scopeBacks.normal())
    return () => onRegisterBack?.(() => false)
  }, [onRegisterBack,scopeBacks])
  const registerNormal = useMemo(() => (fn:()=>boolean) => {scopeBacks.normal=fn},[scopeBacks])
  const registerPrivate = useMemo(() => (fn:()=>boolean) => {scopeBacks.private=fn},[scopeBacks])
  const unlockPrivate = () => {
    const result = advancePrivateBookmarkTap(taps.current,Date.now())
    taps.current=result.state
    if (result.activated) setPrivateUnlocked(value=>!value)
  }
  const needle=query.trim().toLocaleLowerCase()
  const privateVisible=privateMode && privateUnlocked
  return <section aria-label="书签" className="browser-panel browser-places browser-bookmark-manager"
    style={{paddingTop:'var(--sat)',paddingBottom:'var(--sab)'}}
    onClickCapture={event=>{
      if (privateMode && !(event.target as Element).closest('.browser-page-title-tap')) {
        taps.current=EMPTY_PRIVATE_BOOKMARK_TAP
      }
    }}>
    <BrowserPageHeader title="书签" onBack={() => { if (!scopeBacks.private() && !scopeBacks.normal()) onBack() }}
      onTitleActivate={privateMode ? unlockPrivate : undefined}/>
    <div className="browser-places-filter browser-bookmark-filter">
      <div className="browser-input-field">
        <Search size={16} strokeWidth={1.85}/>
        <input type="search" data-field-focus aria-label="搜索书签" placeholder="搜索书签、文件夹或网址" ref={input}
          value={query} autoComplete="off" onChange={event=>setQuery(event.currentTarget.value)}/>
        {query && <BrowserIconButton label="清空搜索" onClick={()=>{setQuery('');input.current?.focus()}}><X size={16}/></BrowserIconButton>}
      </div>
    </div>
    <div className="browser-panel-scroll">
      <div className="browser-places-content browser-bookmark-content">
        <BookmarkCollection scope="normal" library={normal} privateMode={privateMode} query={needle} onOpen={onOpen}
          onChange={onChange} onClear={onClear} onConfirm={onConfirm} readTitle={readTitle} registerBack={registerNormal} onExitSearch={exitSearch}/>
        {privateVisible && <BookmarkCollection scope="private" library={privateLibrary} privateMode={privateMode} query={needle} onOpen={onOpen}
          onChange={onChange} onClear={onClear} onConfirm={onConfirm} readTitle={readTitle} registerBack={registerPrivate} onExitSearch={exitSearch}/>}
      </div>
    </div>
  </section>
}
