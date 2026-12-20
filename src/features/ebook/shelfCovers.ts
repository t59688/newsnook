import { useEffect, useRef, type RefObject } from 'react'
import type { Book } from './model'
import { booksRepository } from './repository'

export const pdfCoverRevision=2
const failedThisVisit=new Set<string>()

export async function pdfShelfCover(book:Book,signal?:AbortSignal):Promise<Blob|undefined>{
  if(book.format!=='pdf')return
  if(book.cover)return book.cover
  const content=await booksRepository.content(book.id)
  if(!content)return
  const abort=new AbortController()
  const stop=()=>abort.abort()
  signal?.addEventListener('abort',stop,{once:true})
  if(signal?.aborted)stop()
  const timer=setTimeout(stop,14_000)
  try{
    const {renderPdfShelfCover}=await import('./formats/pdf')
    abort.signal.throwIfAborted()
    return await renderPdfShelfCover(content,abort.signal)
  }finally{
    clearTimeout(timer);signal?.removeEventListener('abort',stop);abort.abort()
  }
}

function needsCover(book:Book){
  return !book.cover&&!book.coverDesign&&!failedThisVisit.has(book.id)&&(
    book.format==='epub'&&!book.coverChecked||book.format==='pdf'&&book.coverRevision!==pdfCoverRevision
  )
}

export function useOriginalShelfCovers(root:RefObject<HTMLElement|null>,books:readonly Book[],update:()=>void,enabled:boolean){
  const busy=useRef(false)
  useEffect(()=>{
    if(!enabled||!root.current||!books.length)return
    const shelf=root.current
    const abort=new AbortController()
    const visible=new Set<string>()
    const byId=new Map(books.map(book=>[book.id,book]))
    let timer:ReturnType<typeof setTimeout>|undefined
    const schedule=()=>{
      if(abort.signal.aborted||timer||!visible.size)return
      timer=setTimeout(()=>{
        timer=undefined
        if(abort.signal.aborted)return
        if(busy.current){schedule();return}
        busy.current=true
        void (async()=>{
          let changed=false
          for(const id of visible){
            if(abort.signal.aborted)break
            visible.delete(id)
            const book=byId.get(id)
            if(!book||!needsCover(book))continue
            try{
              const cover=book.format==='pdf' ? await pdfShelfCover(book,abort.signal) : await (async()=>{
                const content=await booksRepository.content(book.id)
                return content?(await (await import('./formats/epub')).inspectEpub(content)).cover:undefined
              })()
              if(abort.signal.aborted)break
              const current=await booksRepository.get(book.id)
              if(current&&!current.cover&&!current.coverDesign){
                await booksRepository.update(book.id,{cover,coverChecked:true,
                  ...(book.format==='pdf'?{coverRevision:pdfCoverRevision}:{})})
                changed=true
              }
            }catch{
              if(!abort.signal.aborted){
                if(failedThisVisit.size>=512)failedThisVisit.clear()
                failedThisVisit.add(book.id)
              }
            }
          }
          if(changed&&!abort.signal.aborted)update()
        })().finally(()=>{busy.current=false;schedule()})
      },360)
    }
    const obs=new IntersectionObserver(entries=>{
      for(const item of entries){
        const id=(item.target as HTMLElement).dataset.bookId, book=id&&byId.get(id)
        if(!id)continue
        if(item.isIntersecting&&book&&needsCover(book))visible.add(id)
        else visible.delete(id)
      }
      schedule()
    },{root:shelf,rootMargin:'55px',threshold:.05})
    shelf.querySelectorAll('[data-book-id]').forEach(item=>obs.observe(item))
    return()=>{abort.abort();clearTimeout(timer);obs.disconnect()}
  },[books,enabled,root,update])
}
