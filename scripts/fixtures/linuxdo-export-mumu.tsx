// Debug acceptance fixture. This module is not imported by the application.
// It uses the real topic view, Markdown/export stack and Android share plugin.
// Only the remote forum reads are replaced. No forum login/write is involved.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { LinuxDoTopicView } from '../../src/features/linuxdo/ui/ThreadViews'
import { linuxDoTopics } from '../../src/features/linuxdo/runtime'
import type { LinuxDoPost, LinuxDoTopic } from '../../src/features/linuxdo/types'
const posts: LinuxDoPost[] = Array.from({length:57},(_,i)=>({
  id:1001+i, postNumber:i+1, username:i===0?'fixture-op':'reader-'+(i+1),
  createdAt:'2026-12-24T01:00:00Z', cooked:'<p>这是本地测试楼层 '+(i+1)+'。</p>',
  actions:[{id:2,count:19}], reactions:[{id:'heart',type:'emoji',count:19},{id:'star',type:'emoji',count:2}],
  boosts:i===0?[{id:1,user:{username:'fixture-boost'},cooked:'<p>这条短评属于主帖。</p>'}]:[],replyToPostNumber:i===56?1:undefined,
}))
const topic:LinuxDoTopic={id:987654321,slug:'fixture',title:'导出验收',tags:[],views:1900,likeCount:49,postsCount:57,createdAt:posts[0].createdAt,lastPostedAt:posts[0].createdAt,postStream:{stream:posts.map(p=>p.id),posts:posts.slice(0,5)}}
linuxDoTopics.get=async()=>topic
linuxDoTopics.loadPosts=async(_id,ids)=>posts.filter(p=>ids.includes(p.id)).reverse()
const overlay = document.createElement('div')
overlay.id='newsnook-test-only'
overlay.className='bg-ink text-paper'
Object.assign(overlay.style,{position:'fixed',top:'var(--sat, 0px)',right:'0',bottom:'var(--sab, 0px)',left:'0',zIndex:'55'})
document.body.appendChild(overlay)
const root=createRoot(overlay)
const handler={current:null as null | (()=>boolean)}
const noop=()=>{}
root.render(<LinuxDoTopicView summary={{...topic,posters:[],replyCount:56}} session={{authenticated:false,authMode:'none'}}
  categoriesById={{1:{id:1,name:'Fixture'} as any}} onBack={noop} onCompose={noop} onBoost={noop} onOpenUser={noop} onOpenTopic={noop}
  onOpenTag={noop} onEdit={noop} overlayBackHandlerRef={handler}/>)
Object.assign(window,{disposeExportFixture(){ root.unmount();overlay.remove() }})
