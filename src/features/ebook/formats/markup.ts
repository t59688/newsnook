import type { BookChapter } from './contracts'

const hidden='script,style,iframe,object,embed,form,input,select,button,video,audio,source,link,meta,base,template,title,noscript'
const visible=new Set('a abbr article aside b blockquote br caption cite code col colgroup dd del div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img kbd li main mark ol p pre q rp rt ruby s samp section small span strong sub sup table tbody td th thead tfoot tr u ul wbr'.split(' '))
const raster=/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i

function readMarkup(raw: string): HTMLTemplateElement {
  // Template content stays inert during parsing, so even an img/iframe
  // URL removed below cannot start a request in the live application.
  const template=document.createElement('template')
  template.innerHTML=raw
  const body=template.content
  body.querySelectorAll(hidden).forEach(el=>el.remove())
  for (const vector of Array.from(body.querySelectorAll('svg'))) {
    const nested=vector.querySelector('image')
    const src=nested?.getAttribute('href') || nested?.getAttribute('xlink:href')
    if (src) {
      const image=document.createElement('img');image.setAttribute('src',src)
      image.setAttribute('alt',vector.getAttribute('aria-label') || '')
      vector.replaceWith(image)
    } else {
      const label=vector.getAttribute('aria-label') || vector.querySelector('title')?.textContent
      vector.replaceWith(label || '')
    }
  }
  return template
}

export const markupText=(markup:string)=>readMarkup(markup).content.textContent ?? ''

/** Untrusted books never execute code, apply their CSS, fetch remote resources or navigate the app. */
export async function normalizeBookMarkup(
  markup: string,
  asset?: (href:string)=>Promise<Blob|undefined>,
  link?: (href:string)=>string|undefined,
): Promise<BookChapter> {
  const template=readMarkup(markup), body=template.content, urls: string[] = []
  const knownUrls=new Map<string,string>()
  for(const el of Array.from(body.querySelectorAll('*'))){
    const tag=el.localName
    if(!visible.has(tag)) { el.replaceWith(...Array.from(el.childNodes));continue }
    const href=el.getAttribute('href'), src=el.getAttribute('src'), id=el.getAttribute('id') || el.getAttribute('name')
    const alt=el.getAttribute('alt') || '', lang=el.getAttribute('lang'), direction=el.getAttribute('dir')
    const span=el.getAttribute('colspan'), rowspan=el.getAttribute('rowspan')
    for(const attr of Array.from(el.attributes))el.removeAttribute(attr.name)
    if(id && id.length <= 180)el.setAttribute('data-ebook-anchor',id)
    if(lang && /^[\w-]{1,40}$/.test(lang))el.setAttribute('lang',lang)
    if(direction && ['rtl','ltr','auto'].includes(direction))el.setAttribute('dir',direction)
    if((tag==='td'||tag==='th')&&span&&/^[1-9]\d?$/.test(span))el.setAttribute('colspan',span)
    if((tag==='td'||tag==='th')&&rowspan&&/^[1-9]\d?$/.test(rowspan))el.setAttribute('rowspan',rowspan)
    if(tag==='a'&&href){
      const target=link?.(href) ?? (href.startsWith('#') ? href : undefined)
      if (target) { el.setAttribute('href','#');el.setAttribute('data-ebook-link',target) }
    }
    if(tag==='img') {
      if(!src||!asset){el.replaceWith(alt);continue}
      try{
        let url=knownUrls.get(src)
        if(!url && knownUrls.size<80){
          const blob=await asset(src)
          if(blob&&raster.test(blob.type)){
            url=URL.createObjectURL(blob);urls.push(url);knownUrls.set(src,url)
          }
        }
        if(!url){el.replaceWith(alt);continue}
        el.setAttribute('src',url);el.setAttribute('alt',alt);el.setAttribute('loading','lazy');el.setAttribute('decoding','async')
      }catch{el.replaceWith(alt)}
    }
  }
  return {html:template.innerHTML,dispose:()=>{for(const url of urls)URL.revokeObjectURL(url)}}
}

export function escapeBookText(value:string):string {
  return value.replace(/[&<>"']/g,c=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!)
}
