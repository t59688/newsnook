import { parseHTML } from 'linkedom'
import { publicPreviewUrl } from './openGraph'

export interface LinkPreviewSlot { id:string; href:string; requestUrl:string }
export interface PreparedLinkPreviews { html:string; links:LinkPreviewSlot[] }

function candidate(anchor:Element):string|undefined {
  if(anchor.closest('[data-linuxdo-role="onebox"], [data-linuxdo-role="onebox-topic"], [data-linuxdo-role="quote-header"], [data-linuxdo-role="spoiler"], pre, code, [data-linuxdo-role="poll"]'))return
  const role=anchor.getAttribute('data-linuxdo-role')
  if(role&&role!=='inline-onebox')return
  if(anchor.querySelector('img, video, audio, svg')||!anchor.textContent?.trim())return
  const url=publicPreviewUrl(anchor.getAttribute('href')??'')
  if(!url)return
  const value=new URL(url)
  // Forum topic links are already resolved by Discourse and its own native router.
  if(value.hostname==='linux.do'||value.hostname.endsWith('.linux.do'))return
  if(/\.(?:png|jpe?g|gif|webp|avif|svg|mp[34]|m4a|avi|mkv|zip|rar|7z|apk|pdf|epub|exe|dmg|iso|torrent)$/i.test(value.pathname))return
  return url
}

function canReplace(anchor:Element):boolean {
  const parent=anchor.parentElement
  if(!parent||!['P','LI','DIV'].includes(parent.tagName)||parent.querySelectorAll('a').length!==1)return false
  const text=(anchor.textContent??'').trim()
  const full=(parent.textContent??'').trim()
  const index=full.lastIndexOf(text)
  if(index<0||full.slice(index+text.length).trim())return false
  const prefix=full.slice(0,index).trim()
  return !prefix||/^[^。！？.!?\r\n]{1,28}[:：]$/.test(prefix)
}

/** Build non-interactive, initially empty slots without changing canonical HTML.
 * An isolated React portal can fill each slot without remounting video/iframe
 * elements or replacing the post body when metadata arrives. */
export function prepareLinuxDoLinkPreviews(html:string):PreparedLinkPreviews {
  if(!html.includes('href='))return {html,links:[]}
  try {
    const {document}=parseHTML('<!doctype html><html><body></body></html>')
    document.body.innerHTML=html
    document.body.querySelectorAll('[data-linuxdo-preview-anchor], [data-linuxdo-preview-slot], [data-linuxdo-preview-replace]').forEach(element=>{
      for(const attribute of ['data-linuxdo-preview-anchor','data-linuxdo-preview-slot','data-linuxdo-preview-replace'])element.removeAttribute(attribute)
    })
    const links:LinkPreviewSlot[]=[], seen=new Set<string>(),tails=new Map<Element,Element>()
    for(const anchor of Array.from(document.body.querySelectorAll('a[href]'))){
      const requestUrl=candidate(anchor)
      if(!requestUrl||seen.has(requestUrl))continue
      seen.add(requestUrl)
      const id=String(links.length)
      const slot=document.createElement('span')
      slot.setAttribute('data-linuxdo-preview-slot',id)
      anchor.setAttribute('data-linuxdo-preview-anchor',id)
      if(canReplace(anchor)){
        anchor.setAttribute('data-linuxdo-preview-replace','true')
        anchor.after(slot)
      }else{
        // Do not interrupt a sentence around an authored link; place its preview
        // immediately after the paragraph (not in the middle of its text).
        const block=anchor.closest('p')??anchor
        const tail=tails.get(block)??block
        tail.after(slot);tails.set(block,slot)
      }
      links.push({id,href:anchor.getAttribute('href')!,requestUrl})
    }
    return links.length?{html:document.body.innerHTML,links}:{html,links}
  } catch {return {html,links:[]}}
}
