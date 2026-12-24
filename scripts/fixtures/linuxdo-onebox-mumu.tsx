import React from 'react'
import { createRoot } from 'react-dom/client'
import { LinuxDoTopicView } from '../../src/features/linuxdo/ui/ThreadViews'
import { linuxDoTopics } from '../../src/features/linuxdo/runtime'
import { sanitizeLinuxDoCooked } from '../../src/features/linuxdo/content/sanitize'
import type { LinuxDoPost, LinuxDoTopic } from '../../src/features/linuxdo/types'

// Procedural, offline thumbnail only used by visual acceptance. Links point to
// fixture destinations and no external video/article is requested.
const illustration='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="208" viewBox="0 0 256 208"><rect width="256" height="208" fill="#102936"/><circle cx="181" cy="56" r="29" fill="#e8bf8d"/><path d="M0 165L61 67l67 83 45-49 83 62v45H0z" fill="#315c67"/><path d="M0 178L73 119l50 43 46-28 87 52v22H0z" fill="#101f31"/><circle cx="128" cy="103" r="27" fill="#16222a" opacity=".8"/><path d="M120 88v30l24-15z" fill="#f7e4c4"/></svg>'
const raw1=`<p>突然想到一部值得看的影片：</p>
<aside class="onebox whitelistedgeneric" data-onebox-src="https://www.bilibili.com/video/BVfixture">
<header class="source"><a href="https://www.bilibili.com/">哔哩哔哩</a></header>
<article class="onebox-body"><img src="https://preview.example.invalid/thumbnail.png" class="thumbnail" alt="合成纪录片封面"/><h3><a href="https://www.bilibili.com/video/BVfixture">【纪录影像】穿过群山与城市的光，拾起日常生活中的细碎记忆｜1080P 典藏版</a></h3><p>从晨曦到暮色，在错落的街巷与山川之间记录普通人的故事。更多完整影片和创作简介将留在原站。</p></article></aside>
<p>项目地址：<a class="inline-onebox" href="https://github.com/example/FolioKey">GitHub - example/FolioKey: Local-first 2FA authenticator for Windows and Android with encrypted synchronization. Manage everything in one place.</a></p>
<p>下载：<a class="inline-onebox" href="https://github.com/example/FolioKey/releases/tag/v1.2.3">Release v1.2.3 · example/FolioKey · GitHub</a></p>
<p>官网：<a href="https://example.invalid/long-description">这是作者自己写的普通链接，应当保留完整文字</a>。</p>`
const raw2=`<p>还有几个很实用的站内讨论：</p>
<aside class="onebox discourse-topic"><header class="source">LINUX DO</header><article class="onebox-body"><h3><a href="/t/topic/987650012/6">一个关于原创软件、社区协作及阅读体验的优质讨论</a></h3><p>包含设计规范、无障碍、离线阅读等不同经验，欢迎讨论。</p></article></aside>
<p>前情提要：<a class="inline-onebox" href="/t/topic/987650013">关于移动端设计与易用性的讨论：良好的交互不应该靠解释</a></p>
<aside class="onebox" data-onebox-src="/t/topic/987650014"><header class="source">LINUX DO</header><article class="onebox-body"><h3><a href="/t/topic/987650014">完整复杂预览</a></h3><p>查看作者 <a href="/u/fixture-author">@fixture-author</a> 的更多分享。</p><ul><li>原始条目</li><li>完整内容</li></ul></article></aside>`
const cook=(raw:string)=>sanitizeLinuxDoCooked(raw).replace(/src="https:\/\/preview.example.invalid\/thumbnail.png"/g,'src="data:image/svg+xml,'+encodeURIComponent(illustration)+'"')
const posts:LinuxDoPost[]=[raw1,raw2].map((html,i)=>({id:100+i,postNumber:i+1,username:i?'reviewer':'fixture-author',createdAt:'2026-12-24T02:30:00Z',actions:[{id:2,count:12}],cooked:cook(html)}))
const topic:LinuxDoTopic={id:987650011,slug:'fixture',title:'超链接预览 · 视觉验收',tags:[],views:193,likeCount:24,postsCount:2,createdAt:posts[0].createdAt,lastPostedAt:posts[0].createdAt,postStream:{stream:posts.map(p=>p.id),posts}}
linuxDoTopics.get=async()=>topic
linuxDoTopics.loadPosts=async(_,ids)=>posts.filter(p=>ids.includes(p.id))
const overlay=document.createElement('div');overlay.id='newsnook-onebox-fixture';overlay.className='bg-ink text-paper'
Object.assign(overlay.style,{position:'fixed',top:'var(--sat, 0px)',right:'0',bottom:'var(--sab, 0px)',left:'0',zIndex:'55'})
document.body.append(overlay)
const root=createRoot(overlay)
const back={current:null as null | (()=>boolean)}
const calls:unknown[]=[]; const noop=()=>{}
root.render(<LinuxDoTopicView summary={{...topic,posters:[],replyCount:1}} session={{authenticated:false,authMode:'none'}}
  categoriesById={{1:{id:1,name:'Fixture'} as any}} onBack={noop} onCompose={noop} onBoost={noop}
  onOpenUser={name=>calls.push({kind:'user',name})} onOpenTopic={(target,number)=>calls.push({kind:'topic',id:target.id,number})}
  onOpenTag={noop} onEdit={noop} overlayBackHandlerRef={back}/>)
Object.assign(window,{oneboxCalls:calls,disposeOneboxFixture(){root.unmount();overlay.remove()}})
