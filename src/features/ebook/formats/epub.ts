import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js'

import { resolveArchivePointer } from '../model'
import type { BookSession, ContentsEntry } from './contracts'
import { markupText, normalizeBookMarkup } from './markup'

const MiB=1024*1024
const unsupported = () => new Error('未能读取 EPUB。请确认文件完整、包含正文且无出版商加密。')
const asList=(node:Document|Element, name:string)=>Array.from(node.getElementsByTagName('*')).filter(n=>n.localName===name)
const firstText=(node:Document|Element, name:string)=>asList(node,name)[0]?.textContent?.trim().slice(0,300)
const xml=(str:string)=>new DOMParser().parseFromString(str,'application/xml')

type Chapter={path:string;title:string}
type Meta={title?:string;author?:string;cover?:Blob}
type Resource={path:string;media:string;properties:string}

function openArchive(blob:Blob) {
  const zip=new ZipReader(new BlobReader(blob),{useWebWorkers:false})
  let indexed: Promise<Map<string,FileEntry>>|undefined
  async function entries() {
    if(!indexed)indexed=(async()=>{
      const items=new Map<string,FileEntry>()
      let count=0
      for await(const e of zip.getEntriesGenerator()){
        if(++count>12_000)throw new Error('EPUB 目录过大。')
        if(e.directory || e.filename.startsWith('/'))continue
        const resolved=resolveArchivePointer('', encodeURI(e.filename).replace(/#/g,'%23').replace(/\?/g,'%3F'))
        if(!resolved || items.has(resolved.path))continue
        items.set(resolved.path,e)
      }
      return items
    })()
    return indexed
  }
  async function read(path:string, limit=4*MiB, mime=''): Promise<Blob|undefined>{
    const file=(await entries()).get(path)
    if(!file)return
    if(file.encrypted)throw unsupported()
    if(!Number.isFinite(file.uncompressedSize)||file.uncompressedSize>limit)throw new Error('EPUB 内单个内容文件超过安全大小。')
    const chunks: BlobPart[] = []; let expanded=0
    // A bounded stream also protects against archives with inaccurate size metadata.
    const output=new WritableStream<Uint8Array>({write(chunk){
      expanded+=chunk.byteLength
      if(expanded>limit)throw new Error('EPUB 单个内容文件解压超过上限。')
      chunks.push(new Uint8Array(chunk))
    }})
    await file.getData(output,{checkSignature:true,useWebWorkers:false})
    return new Blob(chunks,{type:mime})
  }
  return {read,close:()=>{void zip.close().catch(()=>{})}}
}

function rasterType(path:string, mime:string) {
  if(/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i.test(mime))return mime
  const ext=/\.(jpe?g|png|webp|gif|avif|bmp)$/i.exec(path)?.[1]?.toLowerCase()
  return ext ? 'image/'+(ext==='jpg'?'jpeg':ext) : undefined
}

async function inspect(archive: ReturnType<typeof openArchive>, coverWanted:boolean) {
  const container=await archive.read('META-INF/container.xml',128*1024)
  if(!container)throw unsupported()
  const root=asList(xml(await container.text()),'rootfile')[0]?.getAttribute('full-path')
  const opfPath=root && resolveArchivePointer('',root)?.path
  const opf=opfPath && await archive.read(opfPath)
  if(!opf || !opfPath)throw unsupported()
  const doc=xml(await opf.text()), manifest=new Map<string,Resource>()
  for(const item of asList(doc,'item')){
    const key=item.getAttribute('id'), href=item.getAttribute('href')
    const to=href && resolveArchivePointer(opfPath,href)
    if(key && to)manifest.set(key,{path:to.path,media:item.getAttribute('media-type')||'',properties:item.getAttribute('properties')||''})
  }
  const chapters:Chapter[]=asList(doc,'itemref')
    .filter(n=>n.getAttribute('linear')!=='no')
    .map(n=>manifest.get(n.getAttribute('idref')||''))
    .filter((r):r is Resource=>Boolean(r && (r.media==='application/xhtml+xml'||r.media==='text/html'||/\.x?html?$/i.test(r.path))))
    .map((r,i)=>({path:r.path,title:'第 '+(i+1)+' 节'}))
  if(!chapters.length)throw unsupported()
  const unique=chapters.filter((c,i)=>chapters.findIndex(x=>x.path===c.path)===i)
  const indexByPath=new Map(unique.map((c,i)=>[c.path,i]))
  const resources=Array.from(manifest.values())
  const media=new Map(resources.map(r=>[r.path,r.media]))
  const nav=resources.find(r=>r.properties.split(/\s+/).includes('nav'))
  const ncx=manifest.get(asList(doc,'spine')[0]?.getAttribute('toc') ?? '') || resources.find(r=>r.media==='application/x-dtbncx+xml')
  const toc: ContentsEntry[]=[]
  const add=(base:string,href:string,label:string,level:number)=>{
    const pointer=resolveArchivePointer(base,href)
    const section=pointer && indexByPath.get(pointer.path)
    if(section===undefined||!label||toc.length>=3000)return
    toc.push({section,title:label.trim().slice(0,160),level:Math.max(0,Math.min(4,level)),target:pointer?.fragment})
    if (!pointer?.fragment || unique[section].title.startsWith('第 ')) unique[section].title=label.trim().slice(0,160)
  }
  if(nav){
    const navigation=await archive.read(nav.path)
    if(navigation){
      const html=new DOMParser().parseFromString(await navigation.text(),'text/html')
      const tree=Array.from(html.querySelectorAll('nav')).find(n=>n.getAttribute('epub:type')?.split(/\s+/).includes('toc')) || html.querySelector('nav')
      for(const a of Array.from(tree?.querySelectorAll('a[href]')??[])){
        let depth=0
        for(let p=a.parentElement;p&&p!==tree;p=p.parentElement)if(p.localName==='ol'||p.localName==='ul')depth++
        add(nav.path,a.getAttribute('href')||'',a.textContent||'',depth-1)
      }
    }
  }
  if(!toc.length&&ncx){
    const source=await archive.read(ncx.path)
    if(source)for(const point of asList(xml(await source.text()),'navPoint')){
      const label=Array.from(point.children).find(n=>n.localName==='navLabel')?.textContent?.trim()
      const href=Array.from(point.children).find(n=>n.localName==='content')?.getAttribute('src')
      let level=0
      for(let p=point.parentElement;p&&p.localName==='navPoint';p=p.parentElement)level++
      if(href&&label)add(ncx.path,href,label,level)
    }
  }
  const meta: Meta={title:firstText(doc,'title'), author:firstText(doc,'creator')}
  if(coverWanted){
    const coverId=asList(doc,'meta').find(n=>n.getAttribute('name')==='cover')?.getAttribute('content')
    let cover=resources.find(r=>r.properties.split(/\s+/).includes('cover-image')) || manifest.get(coverId||'')
    const guide=asList(doc,'reference').find(item=>item.getAttribute('type')?.toLowerCase()==='cover')?.getAttribute('href')
    const guidePath=guide&&resolveArchivePointer(opfPath,guide)?.path
    if(!cover&&guidePath)cover={path:guidePath,media:media.get(guidePath)||'',properties:''}
    if(cover)try{
      let path=cover.path
      let type=rasterType(path,cover.media)
      if(!type&&/\.(?:x?html?|svg)$/i.test(path)){
        const source=await archive.read(path,256*1024)
        if(source){
          const template=document.createElement('template')
          template.innerHTML=await source.text()
          const image=template.content.querySelector('img, image')
          const href=image?.getAttribute('src')||image?.getAttribute('href')||image?.getAttribute('xlink:href')
          const asset=href&&resolveArchivePointer(path,href)?.path
          if(asset){path=asset;type=rasterType(path,media.get(path)||'')}
        }
      }
      if(type)meta.cover=await archive.read(path,5*MiB,type)
    }catch{/* Jacket extraction is optional; the book remains readable. */}
  }
  return {meta,toc:toc.length?toc:unique.map((c,i)=>({section:i,title:c.title})),chapters:unique,indexByPath,media}
}

export async function inspectEpub(blob:Blob) {
  const archive=openArchive(blob)
  try { return (await inspect(archive,true)).meta } finally { archive.close() }
}

export async function openEpub(blob:Blob): Promise<BookSession> {
  const archive=openArchive(blob)
  try {
    const {chapters,indexByPath,media,toc}=await inspect(archive,false)
    const getText=async(index:number)=> {
      const content=await archive.read(chapters[index].path)
      if(!content)throw unsupported()
      return content.text()
    }
    return {
      count:chapters.length,title:i=>chapters[i].title,toc,
      async chapter(index) {
        const base=chapters[index].path
        return normalizeBookMarkup(await getText(index),async href=>{
          const p=resolveArchivePointer(base,href)
          const mime=p && rasterType(p.path,media.get(p.path)||'')
          return p && mime ? archive.read(p.path,12*MiB,mime) : undefined
        },href=>{
          const p=resolveArchivePointer(base,href), section=p && indexByPath.get(p.path)
          return section!==undefined ? String(section)+(p?.fragment?'#'+p.fragment:'') : undefined
        })
      },
      text:async i=>markupText(await getText(i)),
      dispose:archive.close,
    }
  } catch (err) { archive.close();throw err }
}
