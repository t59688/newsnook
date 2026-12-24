import { Capacitor, registerPlugin } from '@capacitor/core'
import { parseHTML } from 'linkedom'
import { decodeResponseBytes } from '../../../lib/textEncoding'

const HEAD_LIMIT = 96 * 1024, IMAGE_LIMIT = 768 * 1024, TIMEOUT = 8000
const rejectedTitle = /^(?:just a moment|attention required|access denied|verify (?:you|that)|captcha|request blocked|please wait|403(?: forbidden)?|404(?: not found)?|502(?: bad gateway)?|503(?: service unavailable)?|访问受限|禁止访问|安全验证|人机验证|请稍候|登录(?:页面|中心)?|sign in|log in)(?:[\s.。…!！]|$)/i

export interface OpenGraphPreview {
  title: string
  description?: string
  siteName?: string
  host: string
  image?: string
  imageWidth?: number
  imageHeight?: number
}

export function publicPreviewUrl(address: string, base?: string): string | undefined {
  try {
    const url = new URL(address, base)
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port
      || !host.includes('.') || host.includes(':') || /^[0-9.]+$/.test(host)
      || /\.(localhost|local|lan|home|internal|test|invalid|example|onion)$/.test(host)) return
    for (const name of url.searchParams.keys()) {
      if (/(token|secret|password|credential|signature|session|authorization|api[_-]?key|access[_-]?key|auth[_-]?code)/i.test(name)) return
    }
    if (/\/(login|logout|oauth|authorize|password-reset|reset-password|invite|activation)(\/.*)?$/i.test(url.pathname)) return
    url.hash = ''
    return url.href
  } catch { return undefined }
}

const clean = (value: string | null | undefined, max: number) => {
  const normalized = value?.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/gu, ' ').trim()
  return normalized ? [...normalized].slice(0, max).join('') : undefined
}

/** Metadata only: a title element without any OG/Twitter fields is not a rich preview. */
export function parseOpenGraphHead(html: string, pageUrl: string): OpenGraphPreview | undefined {
  const prefix = html.slice(0, HEAD_LIMIT)
  const head = prefix.match(/<head\b[^>]*>([\s\S]*?)(?:<\/head\s*>|<body\b|$)/i)?.[1]
  if (!head) return
  try {
    const { document } = parseHTML('<!doctype html><html><head>'+head+'</head><body></body></html>')
    const root = document.querySelector('head')!
    if (root.querySelector('meta[http-equiv="refresh" i]')) return
    const read = (name: string) => root.querySelector(`meta[property="${name}" i], meta[name="${name}" i]`)?.getAttribute('content')
    const documentTitle = clean(root.querySelector('title')?.textContent, 240)
    if (documentTitle && rejectedTitle.test(documentTitle)) return
    const ogTitle = clean(read('og:title') ?? read('twitter:title'), 240)
    const description = clean(read('og:description') ?? read('twitter:description'), 600)
    const image = ['og:image:secure_url','og:image','og:image:url','twitter:image','twitter:image:src']
      .map(name=>read(name)).filter((value):value is string=>Boolean(value))
      .map(value=>publicPreviewUrl(value,pageUrl)).find(Boolean)
    const title = ogTitle ?? ((description || image) ? documentTitle : undefined)
    if (!title || rejectedTitle.test(title)) return
    const width=Number(read('og:image:width')),height=Number(read('og:image:height'))
    const dimensions=width>0&&height>0&&width<=4096&&height<=4096?{imageWidth:width,imageHeight:height}:{}
    return { title, description, image, ...dimensions, siteName: clean(read('og:site_name'), 70), host: new URL(pageUrl).hostname.replace(/^www\./,'') }
  } catch { return undefined }
}

interface NativeResponse { data?: string; contentType?: string; finalUrl?: string }
const native = registerPlugin<{
  request(input: {url:string;kind:'page'|'image';requestId:string}): Promise<NativeResponse>
  cancel(input:{requestId:string}): Promise<void>
}>('PublicPreview')
interface TransportOptions { native?: boolean; fetcher?: typeof fetch }
type Resource = { bytes:Uint8Array; type:string; finalUrl:string }
let sequence=0

async function readResource(address:string, kind:'page'|'image', caller:AbortSignal, options?:TransportOptions): Promise<Resource|undefined> {
  const url=publicPreviewUrl(address)
  if (!url || caller.aborted) return
  const request=new AbortController()
  const stop=()=>request.abort()
  caller.addEventListener('abort',stop,{once:true})
  const timer=setTimeout(stop,TIMEOUT)
  try {
    if (options?.native ?? Capacitor.getPlatform()==='android') {
      const requestId=Date.now().toString(36)+'-og-'+(++sequence).toString(36)
      const cancel=()=>{void native.cancel({requestId}).catch(()=>{})}
      request.signal.addEventListener('abort',cancel,{once:true})
      try {
        const res=await native.request({url,kind,requestId})
        if(request.signal.aborted||!res.data||!res.contentType) return
        const finalUrl=publicPreviewUrl(res.finalUrl||url)
        if(!finalUrl) return
        return {bytes:Uint8Array.from(atob(res.data),c=>c.charCodeAt(0)),type:res.contentType,finalUrl}
      } finally { request.signal.removeEventListener('abort',cancel) }
    }
    // Web previews respect CORS and never forward credentials, referer or
    // arbitrary URLs through the service's article proxy. No redirect handoff.
    const response=await (options?.fetcher??fetch)(url,{
      signal:request.signal, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
      headers:{Accept:kind==='page'?'text/html,application/xhtml+xml;q=0.9':'image/avif,image/webp,image/png,image/jpeg,image/gif'},
    })
    const type=response.headers.get('Content-Type')||''
    const finalUrl=publicPreviewUrl(response.url||url)
    if(!response.ok||!response.body||!finalUrl||!(kind==='page'?/^text\/html|^application\/xhtml\+xml/i:/^image\/(jpeg|png|webp|avif|gif)(;|$)/i).test(type)) return
    const reader=response.body.getReader(),limit=kind==='page'?HEAD_LIMIT:IMAGE_LIMIT
    const data=new Uint8Array(limit);let count=0
    try {
      for (;;) {
        const {done,value}=await reader.read()
        if(done) break
        if(kind==='image'&&value.length>limit-count) return
        const chunk=value.subarray(0,limit-count);data.set(chunk,count);count+=chunk.length
        if(kind==='page'&&count===limit) break
      }
      return request.signal.aborted?undefined:{bytes:data.subarray(0,count),type,finalUrl}
    } finally {void reader.cancel().catch(()=>{});reader.releaseLock()}
  } catch { return undefined }
  finally { clearTimeout(timer);caller.removeEventListener('abort',stop) }
}

export async function fetchOpenGraphPreview(url:string, signal:AbortSignal, options?:TransportOptions):Promise<OpenGraphPreview|undefined> {
  const resource=await readResource(url,'page',signal,options)
  return resource&&!signal.aborted?parseOpenGraphHead(decodeResponseBytes(resource.bytes,resource.type),resource.finalUrl):undefined
}

function bytesAsDataUrl(resource:Resource):string|undefined {
  const type=resource.type.split(';')[0].toLowerCase()
  if(!/^image\/(jpeg|png|webp|avif|gif)$/.test(type)||resource.bytes.length>IMAGE_LIMIT) return
  // Avoid a huge argument list for browser engines with a smaller stack.
  let binary=''
  for(let i=0;i<resource.bytes.length;i+=8192) binary+=String.fromCharCode(...resource.bytes.subarray(i,i+8192))
  return `data:${type};base64,${btoa(binary)}`
}
export async function fetchOpenGraphImage(url:string, signal:AbortSignal, options?:TransportOptions):Promise<string|undefined> {
  const resource=await readResource(url,'image',signal,options)
  return resource&&!signal.aborted?bytesAsDataUrl(resource):undefined
}

type Entry<T> = {
  key:string; controller:AbortController; promise:Promise<T|undefined>; complete:(value:T|undefined)=>void
  references:number; pending:boolean; expires:number
}
/** Bound request fan-out, share concurrent lookups and stop offscreen work
 * as soon as its last subscriber leaves. Completed positive/negative entries
 * are bounded independently; URLs are not persisted across app sessions. */
export class PreviewCache<T> {
  private entries=new Map<string,Entry<T>>()
  private queue:Entry<T>[]=[]
  private active=0
  private readonly load:(url:string,signal:AbortSignal)=>Promise<T|undefined>
  private readonly concurrency:number
  private readonly maxEntries:number
  constructor(load:(url:string,signal:AbortSignal)=>Promise<T|undefined>,concurrency:number,maxEntries:number) {
    this.load=load;this.concurrency=concurrency;this.maxEntries=maxEntries
  }
  read(url:string, signal:AbortSignal):Promise<T|undefined> {
    if(signal.aborted)return Promise.resolve(undefined)
    let entry=this.entries.get(url)
    if(entry&&!entry.pending&&entry.expires<=Date.now()){this.entries.delete(url);entry=undefined}
    if(!entry){
      let complete!:(value:T|undefined)=>void
      const promise=new Promise<T|undefined>(resolve=>{complete=resolve})
      entry={key:url,controller:new AbortController(),promise,complete,references:0,pending:true,expires:0}
      this.entries.set(url,entry);this.queue.push(entry)
    }else{this.entries.delete(url);this.entries.set(url,entry)}
    const item=entry;item.references++
    return new Promise<T|undefined>(resolve=>{
      let finished=false
      const release=(value:T|undefined)=>{
        if(finished)return
        finished=true;signal.removeEventListener('abort',cancel);item.references--
        if(item.pending&&item.references===0){
          item.controller.abort()
          if(this.entries.get(item.key)===item)this.entries.delete(item.key)
        }
        resolve(value)
      }
      const cancel=()=>release(undefined)
      signal.addEventListener('abort',cancel,{once:true})
      if(signal.aborted)cancel()
      void item.promise.then(release)
      this.pump()
    })
  }
  private pump(){
    while(this.active<this.concurrency&&this.queue.length){
      const task=this.queue.shift()!
      if(task.controller.signal.aborted){task.pending=false;task.complete(undefined);continue}
      this.active++
      void Promise.resolve().then(()=>this.load(task.key,task.controller.signal)).then(value=>this.finish(task,value),()=>this.finish(task,undefined))
    }
  }
  private finish(task:Entry<T>,value:T|undefined){
    this.active--;task.pending=false
    task.expires=Date.now()+(value===undefined?2*60_000:15*60_000)
    task.complete(task.controller.signal.aborted?undefined:value)
    if(task.controller.signal.aborted&&this.entries.get(task.key)===task)this.entries.delete(task.key)
    for(const [key,item] of this.entries){
      if(this.entries.size<=this.maxEntries)break
      if(!item.pending)this.entries.delete(key)
    }
    this.pump()
  }
}
export const openGraphCache=new PreviewCache(fetchOpenGraphPreview,3,128)
export const openGraphImageCache=new PreviewCache(fetchOpenGraphImage,1,20)
