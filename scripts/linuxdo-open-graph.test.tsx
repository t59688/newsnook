import assert from 'node:assert/strict'
import React,{act} from 'react'
import {parseHTML} from 'linkedom'
const {window}=parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis,{window,document:window.document,Node:window.Node,Element:window.Element,HTMLElement:window.HTMLElement,HTMLImageElement:window.HTMLImageElement,DOMParser:window.DOMParser,React,IS_REACT_ACT_ENVIRONMENT:true,localStorage:{getItem:()=>null,setItem:()=>{}}})
const {parseOpenGraphHead,publicPreviewUrl,fetchOpenGraphPreview,PreviewCache}=await import('../src/features/linuxdo/content/openGraph')
const {prepareLinuxDoLinkPreviews}=await import('../src/features/linuxdo/content/linkPreviewSlots')
const {sanitizeLinuxDoCooked}=await import('../src/features/linuxdo/content/sanitize')
const {OpenGraphPreviewProvider,OpenGraphLinkPreviews}=await import('../src/features/linuxdo/ui/OpenGraphLinkPreviews')
const {ArticleImagePolicyProvider}=await import('../src/hooks/useArticleImages')
const {createRoot}=await import('react-dom/client')

const url='https://github.com/example/project'
const head='<html><head><title>Official name</title><meta property="og:title" content="社区工具"><meta property="og:description" content="一个完整的开源社区工具"><meta property="og:site_name" content="GitHub"><meta property="og:image" content="https://opengraph.githubassets.com/example/project.png"></head><body></body></html>'
const meta=parseOpenGraphHead(head,url)!
assert.deepEqual(meta,{title:'社区工具',description:'一个完整的开源社区工具',siteName:'GitHub',host:'github.com',image:'https://opengraph.githubassets.com/example/project.png'})
assert.equal(parseOpenGraphHead('<html><head><title>Plain title</title></head></html>',url),undefined)
assert.equal(parseOpenGraphHead('<html><head><title>Just a moment...</title><meta property="og:title" content="Verify"></head></html>',url),undefined)
assert.equal(parseOpenGraphHead('<html><head><title>plain</title></head><body><meta property="og:title" content="body fake"></body></html>',url),undefined)
assert.equal(parseOpenGraphHead('<html><head><meta name="twitter:title" content="X preview"><meta name="twitter:image" content="/cover.png"></head></html>',url)?.image,'https://github.com/cover.png')
assert.equal(parseOpenGraphHead('<html><head><meta property="og:title" content="title"><meta property="og:image" content="http://127.0.0.1/"></head></html>',url)?.image,undefined)
for(const bad of ['http://127.0.0.1','http://[::1]','http://10.0.0.7','https://user:secret@github.com','https://sample.local/','https://example.com:8080/','https://example.com?token=abc','https://example.com/invite/abc','javascript:alert(1)'])assert.equal(publicPreviewUrl(bad),undefined,bad)
let requestInit:RequestInit|undefined
const fetched=await fetchOpenGraphPreview(url,new AbortController().signal,{native:false,fetcher:async(_input,init)=>{requestInit=init;return new Response(head,{headers:{'Content-Type':'text/html; charset=utf-8'}})}})
assert.equal(fetched?.title,meta.title);assert.equal(requestInit?.credentials,'omit');assert.equal(requestInit?.referrerPolicy,'no-referrer');assert.equal(requestInit?.redirect,'error')
const raw=`<p>GitHub：<a class="inline-onebox" href="${url}">GitHub - example/project: A rich project</a></p><p>其他正文<a href="https://example.com/plain">普通链接</a>后续内容。</p><p><a href="https://example.com/plain">同一链接</a></p><p><a href="http://localhost/abc">内网</a></p><aside class="onebox" data-onebox-src="https://example.com/known"><article class="onebox-body"><h3><a href="https://example.com/known">已有预览</a></h3></article></aside><iframe title="existing video" src="https://www.youtube.com/embed/abc"></iframe>`
const prepared=prepareLinuxDoLinkPreviews(sanitizeLinuxDoCooked(raw))
assert.deepEqual(prepared.links.map(l=>l.requestUrl),[url,'https://example.com/plain'])
const scope=parseHTML('<div id="fixture">'+prepared.html+'</div>').document.getElementById('fixture')!
assert.ok(scope.querySelector('a[data-linuxdo-preview-replace]+[data-linuxdo-preview-slot]'))
assert.equal(scope.querySelector('a[href="https://example.com/plain"]')?.hasAttribute('data-linuxdo-preview-replace'),false)
assert.equal(scope.querySelector('a[href="http://localhost/abc"]')?.hasAttribute('data-linuxdo-preview-anchor'),false)
let nativeCalls=0, running=0, high=0
const cache=new PreviewCache<string>(async (link,signal)=>{nativeCalls++;running++;high=Math.max(high,running);await new Promise<void>(resolve=>{const t=setTimeout(resolve,15);signal.addEventListener('abort',()=>{clearTimeout(t);resolve()},{once:true})});running--;return signal.aborted?undefined:link},2,3)
const s=new AbortController(),s2=new AbortController()
const values=await Promise.all([cache.read('a',s.signal),cache.read('a',s2.signal),cache.read('b',s.signal),cache.read('c',s.signal)])
assert.deepEqual(values,['a','a','b','c']);assert.equal(nativeCalls,3);assert.equal(high,2)
const abort=new AbortController();const promise=cache.read('d',abort.signal);abort.abort();assert.equal(await promise,undefined)
assert.equal(await cache.read('a',new AbortController().signal),'a')

let pageCalls=0,imageCalls=0
const reader={page:async(link:string)=>{pageCalls++;return link===url?meta:undefined},image:async()=>{imageCalls++;return 'data:image/png;base64,AA=='}}
const host=document.body.appendChild(document.createElement('div'));const root=createRoot(host)
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve()}
function Demo({noImages=false}:{noImages?:boolean}){
  const body=React.useRef<HTMLDivElement>(null)
  const markup=React.useMemo(()=>({__html:prepared.html}),[])
  return <ArticleImagePolicyProvider mode={noImages?'never':'always'}><OpenGraphPreviewProvider reader={reader}>
    <div ref={body} dangerouslySetInnerHTML={markup}/>
    <OpenGraphLinkPreviews rootRef={body} html={prepared.html} links={prepared.links}/>
  </OpenGraphPreviewProvider></ArticleImagePolicyProvider>
}
await act(async()=>{root.render(<Demo noImages/>);await flush()})
assert.equal(pageCalls,2);assert.equal(imageCalls,0)
assert.equal(host.querySelectorAll('.linuxdo-og-card').length,1)
assert.match(host.querySelector('.linuxdo-og-card')!.textContent!,/社区工具/)
assert.equal(host.querySelector('.linuxdo-og-card img'),null)
assert.equal(host.querySelector('[data-linuxdo-preview-anchor="1"]')?.textContent,'普通链接')
const video=host.querySelector('iframe')
assert.ok(video)
await act(async()=>{root.render(<Demo/>);await flush()})
assert.equal(imageCalls,1)
assert.equal(host.querySelector('iframe'),video,'metadata/image preview must not replace existing embedded media')
assert.equal(host.querySelector('.linuxdo-og-card img')?.getAttribute('src'),'data:image/png;base64,AA==')
const opened:string[]=[]
window.open=((address:string)=>{opened.push(address);return null}) as any
await act(async()=>{host.querySelector('.linuxdo-og-card a')!.dispatchEvent(new window.Event('click',{bubbles:true,cancelable:true}));await flush()})
assert.deepEqual(opened,[url],'click opens original target exactly once')
await act(async()=>root.unmount())
console.log('PASS: actual OG/Twitter metadata, public URL safety, request bounds, fallback, shared cache, independent render and image policy')
