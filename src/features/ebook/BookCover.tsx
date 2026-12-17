
import { memo, useEffect, useState } from 'react'
import type { Book } from './model'
import { coverDesignFor, type CoverDesign } from './libraryDesign'

function CoverArt({design}:{design:CoverDesign}){
  const art=design==='clay'?<><path d="M27 145V84a33 33 0 0 1 66 0v61z" fill="currentColor" opacity=".20"/><circle cx="87" cy="40" r="16" fill="currentColor" opacity=".25"/><path d="M17 122h83" opacity=".35"/></>:
    design==='ivory'?<><path d="M19 17h83v110H19z" opacity=".31"/><path d="M25 97q39-22 70 4" opacity=".37"/><circle cx="82" cy="97" r="11" fill="currentColor" opacity=".67"/><path d="M78 93h8v8h-8z" opacity=".84" stroke="var(--cover-highlight)"/></>:
    design==='pine'?<><path d="M21 61q60 8 92 83H69Q52 90 21 61z" fill="currentColor" opacity=".20"/><path d="M18 95q41-29 88 11" opacity=".47"/><circle cx="33" cy="32" r="4.5" fill="currentColor" opacity=".49"/></>:
    design==='ochre'?<><path d="M16 44h87" opacity=".45"/><circle cx="83" cy="101" r="37" fill="currentColor" opacity=".21"/><path d="M18 91h40v41H18z" fill="var(--cover-highlight)" opacity=".32"/></>:
    design==='navy'?<><circle cx="96" cy="112" r="48" opacity=".37"/><circle cx="96" cy="112" r="31" fill="currentColor" opacity=".15"/><path d="M16 90h19" strokeWidth="3" opacity=".56"/><path d="M16 40h86" opacity=".25"/></>:
    <><path d="M89 46a22 22 0 1 1-23-29c-12 15 5 29 23 29z" fill="currentColor" opacity=".58"/><path d="M15 102c39-15 51 3 92-10m-92 15c39-15 51 3 92-10m-92 15c39-15 51 3 92-10" opacity=".25"/></>
  return <svg className="bk-cover-art" aria-hidden viewBox="0 0 120 150" preserveAspectRatio="xMidYMax meet" stroke="currentColor" fill="none">{art}</svg>
}

export const BookCover=memo(function BookCover({book,design}:{book:Book;design?:CoverDesign}){
  const override=design??book.coverDesign
  const [art,setArt]=useState<{blob:Blob;url:string}|null>(null)
  useEffect(()=>{
    if(!book.cover||override)return
    const blob=book.cover,url=URL.createObjectURL(blob)
    setArt({blob,url})
    return ()=>URL.revokeObjectURL(url)
  },[book.cover,override])
  const resolved=design??coverDesignFor(book)
  const original=!override&&art?.blob===book.cover&&art?.url
  return <div className="bk-jacket" data-format={book.format} data-cover={resolved} data-original-cover={Boolean(original)} aria-hidden>
    {original?<img src={original} alt="" loading="lazy" decoding="async" onError={()=>setArt(null)}
      onLoad={e=>{if(e.currentTarget.naturalWidth<16||e.currentTarget.naturalHeight<16)setArt(null)}}/>:<>
      <CoverArt design={resolved}/>
      <div className="bk-jacket-layout">
        <span className="bk-cover-imprint">FOLIO</span>
        <strong>{book.title}</strong>
        <div><span>{book.author||book.format.toUpperCase()}</span><i/></div>
      </div>
    </>}
  </div>
})
