import React from 'react'
import { createRoot } from 'react-dom/client'
import { LinuxDoTopicView } from '../../src/features/linuxdo/ui/ThreadViews'
import { OpenGraphPreviewProvider } from '../../src/features/linuxdo/ui/OpenGraphLinkPreviews'
import { linuxDoTopics } from '../../src/features/linuxdo/runtime'
import { sanitizeLinuxDoCooked } from '../../src/features/linuxdo/content/sanitize'
import { openGraphCache,openGraphImageCache,parseOpenGraphHead } from '../../src/features/linuxdo/content/openGraph'
import { registerPlugin } from '@capacitor/core'
import type { LinuxDoPost,LinuxDoTopic } from '../../src/features/linuxdo/types'

const repository='https://github.com/example/FolioKey'
const release='https://github.com/example/FolioKey/releases/tag/v1.2.3'
const plain='https://example.com/not-a-rich-preview'
const img='https://opengraph.githubassets.com/example/FolioKey.png'
// Procedural share-image fixture; used only when rendering offline test metadata.
const artwork='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#f2f5fa"/><rect x="0" y="0" width="24" height="630" fill="#3269c7"/><path d="M850 130h245v370H850z" fill="#e4ebf7"/><rect x="903" y="190" rx="24" width="138" height="250" fill="#fff"/><circle cx="972" cy="260" r="35" fill="#3269c7"/><path d="M957 260l10 10 21-23" stroke="#fff" fill="none" stroke-width="7"/><path d="M923 333h99M923 360h77M923 387h91" stroke="#a4badb" stroke-width="10" stroke-linecap="round"/><text x="88" y="178" font-family="Arial,sans-serif" font-size="35" font-weight="600" fill="#516483">OPEN SOURCE</text><text x="88" y="315" font-size="100" font-family="Arial,sans-serif" font-weight="bold" fill="#172a45">FolioKey</text><text x="92" y="402" font-size="32" font-family="Arial,sans-serif" fill="#536882">A local-first authenticator</text><text x="92" y="500" font-size="24" font-family="Arial,sans-serif" fill="#667d9f">example / FolioKey</text></svg>'
const pageHtml=(title:string,description:string,image?:string)=>`<html><head><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:site_name" content="GitHub">${image?`<meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`:''}</head></html>`
const data=new Map([
  [repository,parseOpenGraphHead(pageHtml('FolioKey · 跨平台身份验证器','本地优先的双重验证工具，支持 Windows 与 Android，端侧加密、跨设备同步和离线访问。',img),repository)],
  [release,parseOpenGraphHead(pageHtml('FolioKey v1.2.3','新版本增强了跨设备同步，并优化了 Android 阅读和操作体验。'),release)],
])
const calls:string[]=[]
const reader={page:async(url:string)=>{calls.push(url);return data.get(url)},image:async()=>('data:image/svg+xml,'+encodeURIComponent(artwork))}
const raw=`<p>分享一下最近看到的开源工具：</p><p>GitHub：<a class="inline-onebox" href="${repository}">GitHub - example/FolioKey: Local-first 2FA authenticator</a></p><p>下载：<a class="inline-onebox" href="${release}">Release v1.2.3 · example/FolioKey · GitHub</a></p><p>无法解析的页面：<a href="${plain}">原始网页链接</a></p><p>这是作者自己的<a href="https://example.com/other">正文超链接</a>，后面的句子仍然正常显示。</p>`
const posts:LinuxDoPost[]=[{id:901,postNumber:1,username:'preview-fixture',createdAt:'2026-12-24T03:00:00Z',actions:[{id:2,count:20}],cooked:sanitizeLinuxDoCooked(raw)}]
const topic:LinuxDoTopic={id:987650091,slug:'fixture',title:'OpenGraph 预览 · 验收',tags:[],views:194,likeCount:20,postsCount:1,createdAt:posts[0].createdAt,lastPostedAt:posts[0].createdAt,postStream:{stream:[901],posts}}
linuxDoTopics.get=async()=>topic
linuxDoTopics.loadPosts=async()=>posts
const overlay=document.createElement('div');overlay.id='newsnook-og-fixture';overlay.className='bg-ink text-paper'
Object.assign(overlay.style,{position:'fixed',top:'var(--sat, 0px)',right:'0',bottom:'var(--sab,0px)',left:'0',zIndex:'55'})
document.body.append(overlay)
const root=createRoot(overlay),back={current:null as null | (()=>boolean)},noop=()=>{}
root.render(<OpenGraphPreviewProvider reader={reader}><LinuxDoTopicView summary={{...topic,posters:[],replyCount:0}} session={{authenticated:false,authMode:'none'}}
  categoriesById={{1:{id:1,name:'Fixture'} as any}} onBack={noop} onCompose={noop} onBoost={noop}
  onOpenUser={noop} onOpenTopic={noop} onOpenTag={noop} onEdit={noop} overlayBackHandlerRef={back}/></OpenGraphPreviewProvider>)
Object.assign(window,{ogCalls:calls,disposeOGFixture(){root.unmount();overlay.remove()},showLiveOGFixture(){
  const link='https://github.com/discourse/discourse'
  const livePost:LinuxDoPost={...posts[0],id:902,cooked:sanitizeLinuxDoCooked('<p>公开项目链接（真实网页解析）：</p><p><a href="'+link+'">'+link+'</a></p>')}
  const liveTopic:LinuxDoTopic={...topic,id:987650092,title:'真实 OpenGraph · GitHub',postStream:{stream:[902],posts:[livePost]}}
  linuxDoTopics.get=async()=>liveTopic
  linuxDoTopics.loadPosts=async()=>[livePost]
  // No injected provider: this is the app's actual native network + cache + renderer.
  root.render(<LinuxDoTopicView key="live" summary={{...liveTopic,posters:[],replyCount:0}} session={{authenticated:false,authMode:'none'}}
    categoriesById={{1:{id:1,name:'Fixture'} as any}} onBack={noop} onCompose={noop} onBoost={noop}
    onOpenUser={noop} onOpenTopic={noop} onOpenTag={noop} onEdit={noop} overlayBackHandlerRef={back}/>)
},async livePublicOG(){
  const c=new AbortController()
  const preview=await openGraphCache.read('https://github.com/discourse/discourse',c.signal)
  if(!preview)return {available:false}
  const image=preview.image?await openGraphImageCache.read(preview.image,c.signal):undefined
  return {available:true,title:preview.title,site:preview.siteName,host:preview.host,description:Boolean(preview.description),image:Boolean(image)}
},async nativeBlockedPreview(){
  const plugin=registerPlugin<{request(o:{url:string;kind:string;requestId:string}):Promise<{data?:string}>}>('PublicPreview')
  const samples=['http://127.0.0.1:1/','http://10.0.0.7/','https://www.example.com:8080/','https://guest:secret@example.com/','https://example.com/?token=not-real']
  const replies=await Promise.all(samples.map((url,i)=>plugin.request({url,kind:'page',requestId:'blocked-og-'+Date.now()+'-'+i})))
  return replies.every(r=>!r.data)
}})
