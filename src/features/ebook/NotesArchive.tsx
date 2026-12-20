
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Bookmark, BookOpen, Check, ChevronDown, Copy, Download, Highlighter, NotebookPen, PenLine, Share2, Trash2 } from 'lucide-react'
import { BookPanel } from './BookPanel'
import { BookSearchField } from './BookSearchField'
import { QuoteCardSheet, type QuoteCardPayload } from './QuoteCardSheet'
import { annotationDisplayText, annotationName, findLibraryAnnotations, noteMarkdown } from './libraryDesign'
import { booksRepository } from './repository'
import { bookPositionLabel, type Annotation, type Book } from './model'
import { exportMarkdownFile } from '../../lib/articleMarkdown'

const kinds=[['all','全部'],['note','笔记'],['highlight','划线'],['bookmark','书签']] as const
const dateFormat=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric'})
const symbols={note:PenLine,highlight:Highlighter,bookmark:Bookmark}
export function NotesArchive({books,onRead,visible}:{books:readonly Book[];visible:boolean;onRead:(book:Book,mark:Annotation)=>void}){
  const [notes,setNotes]=useState<Annotation[]|null>(null),[failure,setFailure]=useState(''),[refresh,setRefresh]=useState(0)
  const [query,setQuery]=useState(''),[kind,setKind]=useState<Annotation['kind']|'all'>('all'),[bookId,setBookId]=useState('')
  const [bookPicker,setBookPicker]=useState(false),[selected,setSelected]=useState<Annotation|null>(null)
  const [action,setAction]=useState<'edit'|'remove'|null>(null),[text,setText]=useState(''),[busy,setBusy]=useState(false)
  const [notice,setNotice]=useState(''),[quoteCard,setQuoteCard]=useState<QuoteCardPayload|null>(null)
  useEffect(()=>{
    if(!visible)return
    let live=true
    setFailure('')
    void booksRepository.annotationArchive().then(items=>{if(live)setNotes(items)}).catch(()=>{if(live)setFailure('笔记暂时无法载入。')})
    return()=>{live=false}
  },[refresh,visible])
  const byId=useMemo(()=>new Map(books.map(book=>[book.id,book])),[books])
  const annotatedBooks=useMemo(()=>new Set(notes?.map(n=>n.bookId)),[notes])
  const shown=useMemo(()=>findLibraryAnnotations(notes??[],books,{query,kind,bookId}),[bookId,books,kind,notes,query])
  const close=()=>{if(!busy){setSelected(null);setAction(null)}}
  const openAction=(mark:Annotation,kind:'edit'|'remove')=>{setSelected(mark);setAction(kind);setText(mark.label);setNotice('')}
  const copy=async(mark:Annotation)=>{
    const book=byId.get(mark.bookId)
    if(!book)return
    try{await navigator.clipboard.writeText([mark.quote,mark.kind==='note'?mark.label:null].filter(Boolean).join('\n\n')||annotationDisplayText(mark,book));setNotice('已复制。')}
    catch{setNotice('暂时无法访问剪贴板。')}
  }
  const save=async()=>{
    if(!selected||busy)return
    setBusy(true);setNotice('')
    try{
      if(action==='remove'){
        await booksRepository.removeAnnotation(selected.id)
        setNotes(current=>current?.filter(row=>row.id!==selected.id)??[])
        setNotice('已删除'+annotationName[selected.kind]+'。')
      }else if(action==='edit'&&text.trim()){
        const updated=await booksRepository.editNote(selected.id,text)
        if(!updated)throw new Error('missing note')
        setNotes(current=>current?.map(row=>row.id===updated.id?updated:row)??[updated]);setNotice('笔记已保存。')
      }
      setAction(null);setSelected(null)
    }catch{setNotice('暂时无法保存更改，请重试。')}
    finally{setBusy(false)}
  }
  const saveFile=async()=>{
    if(!shown.length)return
    try{
      await exportMarkdownFile(noteMarkdown(shown,books),'书房笔记.md','导出书房笔记');setNotice('笔记已导出。')
    }catch{setNotice('暂时无法导出笔记。')}
  }
  return <section className="bk-notebook" aria-label="书房笔记">
    <div className="bk-notes-tools">
      <BookSearchField label="搜索笔记、摘录或书名" placeholder="搜索笔记、摘录或书名" value={query} onChange={setQuery}/>
      <button className="bk-icon bk-notes-export" aria-label="导出筛选结果" disabled={!shown.length} onClick={()=>void saveFile()}><Download size={18}/></button>
    </div>
    <div className="bk-notes-filters">
      <div className="bk-shelf-filter" role="group" aria-label="标记类型">{kinds.map(([id,label])=><button key={id} aria-pressed={kind===id} onClick={()=>setKind(id)}>{label}</button>)}</div>
      <button type="button" className="bk-shelf-sort" aria-haspopup="dialog" onClick={()=>setBookPicker(true)}>{byId.get(bookId)?.title||'所有书目'}<ChevronDown size={15}/></button>
    </div>
    <p className="bk-notes-count" role="status">{notice||(!failure&&notes?shown.length+' 条记录':'')}</p>
    {failure?<div className="bk-shelf-message" role="alert">{failure}<br/><button className="bk-btn" onClick={()=>setRefresh(n=>n+1)}>重试</button></div>:
      !notes?<div className="bk-shelf-message" role="status">正在打开笔记…</div>:
      !shown.length?<div className="bk-notes-empty"><NotebookPen size={34} strokeWidth={1.35}/><h2>{query||kind!=='all'||bookId?'没有匹配的笔记':'把想留下的，记在这里'}</h2><p>{query||kind!=='all'||bookId?'试试其他关键词或筛选条件。':'阅读时划一条线、写一段笔记，或给当前页夹一枚书签。'}</p></div>:
      <div className="bk-note-grid">{shown.map(mark=>{
        const book=byId.get(mark.bookId)!
        const Icon=symbols[mark.kind]
        const where=bookPositionLabel(book.format,mark.place.section)
        return <article className="bk-note-card" data-kind={mark.kind} data-note-id={mark.id} key={mark.id}>
          <div className="bk-note-meta"><span><Icon size={14}/> {annotationName[mark.kind]}</span><time dateTime={new Date(mark.updatedAt??mark.createdAt).toISOString()}>{dateFormat.format(mark.updatedAt??mark.createdAt)}</time></div>
          {mark.quote&&<blockquote>{mark.quote}</blockquote>}
          {(mark.kind==='note'||book.format!=='pdf'&&!mark.quote)&&<p className="bk-note-text">{mark.label}</p>}
          <div className="bk-note-footer">
            <button className="bk-note-source" title={'回到原文 · '+book.title} aria-label={'回到原文 · '+book.title+' · '+where} onClick={()=>onRead(book,mark)}>
              <div><strong>{book.title}</strong><small>{where}</small></div><ArrowUpRight size={16}/>
            </button>
            <div className="bk-note-actions">
              {(mark.quote||mark.kind==='note')&&<button className="bk-icon" aria-label="生成书摘卡" onClick={()=>setQuoteCard({quote:mark.quote||mark.label,note:mark.quote&&mark.kind==='note'?mark.label:undefined,bookTitle:book.title,author:book.author})}><Share2 size={15}/></button>}
              {mark.kind==='note'&&<button className="bk-icon" aria-label="编辑笔记" onClick={()=>openAction(mark,'edit')}><PenLine size={16}/></button>}
              <button className="bk-icon" aria-label="复制记录" onClick={()=>void copy(mark)}><Copy size={16}/></button>
              <button className="bk-icon" aria-label={'删除'+annotationName[mark.kind]} onClick={()=>openAction(mark,'remove')}><Trash2 size={16}/></button>
            </div>
          </div>
        </article>
      })}</div>}
    {bookPicker&&<BookPanel title="选择书目" leading={<BookOpen size={19}/>} onClose={()=>setBookPicker(false)}>
      <button className="bk-list-row" onClick={()=>{setBookId('');setBookPicker(false)}}>所有书目{!bookId&&<Check size={17}/>}</button>
      {books.filter(book=>annotatedBooks.has(book.id)).map(book=><button key={book.id} className="bk-list-row" onClick={()=>{setBookId(book.id);setBookPicker(false)}}><span>{book.title}</span>{bookId===book.id&&<Check size={17}/>}</button>)}
    </BookPanel>}
    {selected&&action&&<BookPanel title={action==='edit'?'编辑笔记':'删除'+annotationName[selected.kind]} leading={action==='edit'?<PenLine size={19}/>:<Trash2 size={19}/>} onClose={close}>
      {action==='edit'?<form className="bk-form" onSubmit={event=>{event.preventDefault();void save()}}>
        {selected.quote&&<blockquote>{selected.quote}</blockquote>}
        <label>笔记<textarea className="bk-field" data-field-focus="border" autoFocus rows={6} maxLength={2500} value={text} onChange={event=>setText(event.target.value)}/></label>
        <button type="submit" className="bk-btn bk-primary" disabled={busy||!text.trim()}>保存笔记</button>
        {notice&&<p role="alert">{notice}</p>}
      </form>:<div className="bk-form"><p>将移除这条{annotationName[selected.kind]}，原文和其他标记保留。</p>
        <div className="bk-form-actions"><button className="bk-btn" disabled={busy} onClick={close}>取消</button><button className="bk-btn bk-danger" disabled={busy} onClick={()=>void save()}>确认删除</button></div>
        {notice&&<p role="alert">{notice}</p>}
      </div>}
    </BookPanel>}
    {quoteCard&&<QuoteCardSheet payload={quoteCard} onClose={()=>setQuoteCard(null)}/>}
  </section>
}
