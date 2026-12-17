import { classifyBook, decodeBookText, defaultReadingPlace, importFileLimit, inferTitle } from './model'
import type { Book, BookFormat } from './model'
import { booksRepository } from './repository'
import type { BookSession, RequestPdfPassword } from './formats/contracts'

const BLOCK=1024*1024
export async function fingerprintBook(content:Blob):Promise<string>{
  // Digest all bytes with bounded heap use; include the file length independently of its name.
  if(!globalThis.crypto?.subtle)throw new Error('当前环境无法验证本地文件。')
  const parts=new Uint8Array(Math.ceil(content.size/BLOCK)*32+8)
  new DataView(parts.buffer).setBigUint64(0,BigInt(content.size),false)
  for(let offset=0,index=8;offset<content.size;offset+=BLOCK,index+=32){
    const data=await content.slice(offset,offset+BLOCK).arrayBuffer()
    parts.set(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),index)
  }
  const result=new Uint8Array(await crypto.subtle.digest('SHA-256',parts))
  return Array.from(result,b=>b.toString(16).padStart(2,'0')).join('')
}

async function validateFile(file:Blob, format:BookFormat){
  const head=new Uint8Array(await file.slice(0,4096).arrayBuffer())
  if(format==='pdf'&&!new TextDecoder('iso-8859-1').decode(head.subarray(0,1024)).includes('%PDF-'))throw new Error('不是有效的 PDF 文件。')
  if(format==='epub'&&!(head[0]===80&&head[1]===75&&head[2]===3&&head[3]===4))throw new Error('不是有效的 EPUB 文件。')
  if(format==='txt'||format==='md'){
    // Inspect a bounded sample; a terminal multibyte character may span the sample boundary.
    let last:unknown
    for(let i=0;i<=Math.min(3,head.length);i++){
      try{decodeBookText(head.subarray(0,head.length-i));return}
      catch(err){last=err}
    }
    throw last
  }
}

export async function importEbook(file:File):Promise<'imported'|'duplicate'>{
  const format=classifyBook(file.name)
  if(!format)throw new Error('支持 EPUB、PDF、TXT 和 Markdown。')
  if(!file.size)throw new Error('文件为空。')
  if(file.size>importFileLimit(format))throw new Error('文件大于 '+(importFileLimit(format)/(1024*1024))+' MB。')
  await validateFile(file,format)
  const id=await fingerprintBook(file)
  if(await booksRepository.get(id))return 'duplicate'
  let title=inferTitle(file.name),author:string|undefined,cover:Blob|undefined
  if(format==='epub'){
    const meta=await (await import('./formats/epub')).inspectEpub(file)
    title=meta.title||title;author=meta.author;cover=meta.cover
  }
  const entry:Book={
    id,name:file.name,title,author,cover,coverChecked:format==='epub',format,size:file.size,
    importedAt:Date.now(),progress:0,place:defaultReadingPlace,
  }
  return await booksRepository.insert(entry,file)?'imported':'duplicate'
}

export async function openEbookSession(book:Book, onPassword?:RequestPdfPassword):Promise<BookSession>{
  const blob=await booksRepository.content(book.id)
  if(!blob)throw new Error('原文件未找到。请重新导入此书。')
  if(book.format==='epub')return (await import('./formats/epub')).openEpub(blob)
  if(book.format==='pdf')return (await import('./formats/pdf')).openPdf(blob,onPassword)
  return (await import('./formats/text')).openTextBook(blob,book.format)
}
