import assert from 'node:assert/strict'
import React, { act } from 'react'
import { parseHTML } from 'linkedom'
import type { LinuxDoPost } from '../src/features/linuxdo/types'
const { window } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, { window, document: window.document, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement, DOMParser: window.DOMParser, React, IS_REACT_ACT_ENVIRONMENT: true })
window.HTMLElement.prototype.getClientRects = (() => [{ width: 1 }]) as any
window.getComputedStyle = (() => ({ visibility: 'visible' })) as any
const { prepareLinuxDoMarkdown } = await import('../src/features/linuxdo/topic/markdownExport')
const { TopicExportAction } = await import('../src/features/linuxdo/ui/TopicExportAction')
const { createRoot } = await import('react-dom/client')
const post = (id: number): LinuxDoPost => ({ id, postNumber: id - 100, topicId: 10, username: 'user'+id, name: '作者'+id, createdAt: '2026-12-24T00:00:00Z', cooked: '<p>可见正文 '+id+' <img src="/smile.png" alt=":smile:"></p>', actions: [{id:2,count:3}], reactions: [{ id:'heart', count:3, type:'emoji' },{id:'star',count:2,type:'emoji'}], boosts: id===101?[{id:5,user:{username:'booster'},cooked:'<p>置于主帖的短评</p>'}]:[], replyToPostNumber: id===159?1:undefined })
const ids = Array.from({length:59},(_,i)=>101+i).filter(i=>i!==122)
const topic = { id:10,title:'讨论/专题_[A]',slug:'topic',views:12,likeCount:8,createdAt:'2026',lastPostedAt:'2026',tags:[],postsCount:59,postStream:{stream:[...ids,105],posts:[post(103),post(101),post(103)]} }
const batches: number[][]=[]
const service = { get:async()=>topic, loadPosts:async(_:number, batch:number[])=>{batches.push(batch);return batch.slice().reverse().map(post)} }
const progress:number[]=[]
const good = await prepareLinuxDoMarkdown(service,topic,new AbortController().signal,p=>progress.push(p.done))
assert.equal(good.count,58); assert.deepEqual(batches.map(b=>b.length),[20,20,16])
assert.equal(good.markdown.match(/^## \[/gm)?.length,58)
assert.ok(good.markdown.indexOf('[#1 主帖]')<good.markdown.indexOf('[#2 回复]'))
assert.match(good.markdown,/回复 \[#1\]\(https:\/\/linux.do\/t\/topic\/10\/1\)/)
assert.match(good.markdown,/Boost 短评 · 1/);assert.match(good.markdown,/@booster/);assert.match(good.markdown,/点赞：3 · :star: × 2/);assert.match(good.markdown,/:smile:/)
assert.deepEqual(progress,[2,22,42,58]);assert.equal(good.fileName,'LinuxDO-10-讨论-专题_[A].md');assert.ok(good.markdown.startsWith('# 讨论/专题\\_\\[A\\]'))
await assert.rejects(prepareLinuxDoMarkdown({...service,loadPosts:async()=>[]},topic,new AbortController().signal,()=>{}),/部分楼层/)
await assert.rejects(prepareLinuxDoMarkdown({...service,get:async()=>({...topic,id:55})},topic,new AbortController().signal,()=>{}),/不匹配/)
const cancelled=new AbortController();let calls=0
await assert.rejects(prepareLinuxDoMarkdown({...service,loadPosts:async()=>{calls++;cancelled.abort();return[]}},topic,cancelled.signal,()=>{}),{name:'AbortError'});assert.equal(calls,1)
const root = createRoot(document.body.appendChild(document.createElement('main')))
const back={current:null as null | (()=>boolean)};const notices:string[]=[];let saves=0;let shares=0;let payload=''
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()}
const click=async(el:Element|null)=>{assert.ok(el);await act(async()=>{el.dispatchEvent(new window.Event('click',{bubbles:true}));await flush()})}
let fail=true
const uiService={...service,loadPosts:async(i:number,b:number[])=>fail?[]:service.loadPosts(i,b)}
await act(async()=>{root.render(<TopicExportAction topic={topic} service={uiService} back={back} notify={s=>notices.push(s)} save={async(md)=>{saves++;payload=md;if(saves===1)throw new Error('磁盘空间不足');return saves===2?'cancelled':'saved-to-downloads'}} share={async()=>{shares++;return 'cancelled'}}/>);await flush()})
await click(document.querySelector('[aria-label="导出帖子为 Markdown"]')); assert.match(document.querySelector('[role=alert]')!.textContent!,/部分楼层/); assert.equal(saves,0)
const primary=()=>document.querySelector('.linuxdo-export-primary')
const shareButton=()=>document.querySelector('.linuxdo-export-actions .linuxdo-export-secondary')
fail=false;await click(document.querySelector('.linuxdo-export-full'));assert.match(document.body.textContent!,/已整理 58/)
assert.match(primary()!.textContent!,/保存到本地/);assert.match(shareButton()!.textContent!,/分享/)
await click(shareButton());assert.equal(shares,1);assert.equal(saves,0);assert.ok(document.querySelector('[role=dialog]'),'cancelled share keeps prepared result')
await click(primary());assert.equal(saves,1);assert.match(document.querySelector('[role=alert]')!.textContent!,/磁盘空间不足/);assert.equal(notices.length,0)
await click(primary());assert.equal(saves,2);assert.ok(document.querySelector('[role=dialog]'),'cancelled local save keeps prepared result')
await click(primary());assert.equal(saves,3);assert.equal(payload,good.markdown);assert.equal(notices[0],'已保存至 下载/NewsNook');assert.equal(document.querySelector('[role=dialog]'),null,'successful local save dismisses the sheet')
await click(document.querySelector('[aria-label="导出帖子为 Markdown"]'));await act(async()=>{assert.equal(back.current?.(),true);await flush()});assert.equal(document.querySelector('[role=dialog]'),null)
await act(async()=>root.unmount())
console.log('PASS: 58 visible floors, gaps, duplicates, ordering, reply, reactions, Boost, cancellation, missing floor, retry, share cancellation and Android Back')
