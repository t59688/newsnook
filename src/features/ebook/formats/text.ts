import { markdownToSafeHtml } from '../../../lib/markdown'
import { decodeBookText, splitTextBook } from '../model'

import type { BookChapter, BookSession } from './contracts'
import { escapeBookText, markupText, normalizeBookMarkup } from './markup'

export async function openTextBook(blob:Blob, format:'txt'|'md'): Promise<BookSession> {
  const chapters=splitTextBook(decodeBookText(new Uint8Array(await blob.arrayBuffer())),format)
  async function chapter(i:number):Promise<BookChapter>{
    const {raw}=chapters[i]
    if(format==='md'){
      const parsed=await normalizeBookMarkup(markdownToSafeHtml(raw))
      const bag=new DOMParser().parseFromString(parsed.html,'text/html')
      for(const node of Array.from(bag.querySelectorAll('h1,h2,h3,h4,h5,h6'))){
        const title=node.textContent?.trim()
        if(title)node.setAttribute('data-ebook-anchor',title.toLowerCase().replace(/\s+/g,'-'))
      }
      return {...parsed,html:bag.body.innerHTML}
    }
    const html=raw.split(/\n{2,}/).filter(Boolean).map(paragraph=>'<p>'+escapeBookText(paragraph).replace(/\n/g,'<br>')+'</p>').join('')
    return {html}
  }
  return {
    count:chapters.length,title:i=>chapters[i].title,
    toc:chapters.map((c,i)=>({section:i,title:c.title})),
    chapter,text:async i=>markupText((await chapter(i)).html),
    dispose(){ /* no external resources */ },
  }
}
