
import { useEffect, useRef, type RefObject } from 'react'
import type { Book } from './model'
import { booksRepository } from './repository'

const automaticPdfLimit=24*1024*1024
const explicitPdfLimit=48*1024*1024
const attempted=new Set<string>()

export async function pdfShelfCover(book:Book,explicit=false):Promise<Blob|undefined>{
  if(book.format!=='pdf'||book.size>(explicit?explicitPdfLimit:automaticPdfLimit))return
  const content=await booksRepository.content(book.id)
  if(!content)return
  const session=await (await import('./formats/pdf')).openPdf(content)
  const canvas=document.createElement('canvas')
  const abort=new AbortController()
  const timer=setTimeout(()=>abort.abort(),9500)
  try{
    if(!explicit&&!await session.hasPdfCover?.())return
    await session.renderPdf?.({index:0,width:204,height:288,zoom:1,pixelBudget:80_000,canvas,
      layer:document.createElement('div'),signal:abort.signal})
    const context=canvas.getContext('2d')
    if(!context||canvas.width<24||canvas.height<24)return
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
    let ink=0
    for(let i=0;i<pixels.length;i+=16)if(pixels[i+3]>12&&Math.min(pixels[i],pixels[i+1],pixels[i+2])<234)ink++
    if(ink<16)return
    return await new Promise<Blob|undefined>(resolve=>canvas.toBlob(blob=>resolve(blob??undefined),'image/webp',.86))
  } finally {
    clearTimeout(timer);abort.abort();session.dispose();canvas.width=canvas.height=0
  }
}

export function useOriginalShelfCovers(root:RefObject<HTMLElement|null>,books:readonly Book[],update:()=>void,enabled:boolean){
  const latest=useRef({books,update});latest.current={books,update}
  const busy=useRef(false)
  useEffect(()=>{
    if(!enabled||!root.current||!books.length)return
    const shelf=root.current
    let live=true,timer:ReturnType<typeof setTimeout>|undefined
    const observer=new IntersectionObserver(entries=>{
      const allowed=(book:Book)=>!book.cover&&!book.coverChecked&&!book.coverDesign&&
        (book.format==='epub'||book.format==='pdf'&&book.size<=automaticPdfLimit)
      const items=entries.filter(item=>item.isIntersecting)
        .map(item=>latest.current.books.find(book=>book.id===(item.target as HTMLElement).dataset.bookId))
        .filter((book):book is Book=>Boolean(book&&allowed(book)&&!attempted.has(book.id)))
      if(!items.length||busy.current||timer)return
      timer=setTimeout(()=>{
        timer=undefined
        if(!live||busy.current)return
        busy.current=true
        void (async()=>{
          for(const book of items.slice(0,3)){
            if(!live)break
            if(attempted.size>=512)attempted.clear()
            attempted.add(book.id)
            try{
              const cover=book.format==='pdf' ? await pdfShelfCover(book) : await (async()=>{
                const content=await booksRepository.content(book.id)
                return content?(await (await import('./formats/epub')).inspectEpub(content)).cover:undefined
              })()
              const current=await booksRepository.get(book.id)
              if(!current?.cover&&!current?.coverDesign)await booksRepository.update(book.id,{cover,coverChecked:true})
            }catch{/* Generated cover remains available when an optional original cannot be opened. */}
          }
        })().finally(()=>{busy.current=false;if(live)latest.current.update()})
      },460)
    },{root:shelf,rootMargin:'40px',threshold:.1})
    shelf.querySelectorAll('[data-book-id]').forEach(item=>observer.observe(item))
    return()=>{live=false;clearTimeout(timer);observer.disconnect()}
  },[books,enabled,root])
}
