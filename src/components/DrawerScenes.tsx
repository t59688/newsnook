import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft, BookOpen, Check, ChevronRight, Clapperboard, Cpu, Ellipsis, FlaskConical, Globe,
  Layers, LayoutTemplate, Link2, MessagesSquare, Newspaper, Search, Settings2, Sparkles, Terminal,
  TrendingUp, type LucideIcon,
} from 'lucide-react'
import type { PresetSwitcherProps } from './PresetSwitcher'
import { BROWSER_ENGINES, loadBrowserSearchEngine, resolveBrowserAddress } from '../features/browser/browserPreferences'
import './DrawerScenes.css'

type Model = Omit<PresetSwitcherProps,'variant'>
type Item = {id:string; name:string; description?:string; active?:boolean; builtin?:boolean}
type Group = 'builtin'|'custom'|'cms'|'community'
const titles: Record<Group,string> = {builtin:'内置场景',custom:'我的场景',cms:'CMS 站点',community:'社区'}

/** 双列卡片每个场景都要有图标：内置/社区按名称映射，其余回落到组级图标。 */
const BUILTIN_ICONS: Record<string,LucideIcon> = {
  中国资讯: Newspaper, 全球视野: Globe, 财经商业: TrendingUp, 科技数码: Cpu,
  'AI 前沿': Sparkles, 科学知识: FlaskConical, 深度人文: BookOpen, 文体生活: Clapperboard,
}
const COMMUNITY_ICONS: Record<string,LucideIcon> = { 知乎: MessagesSquare, 'Linux.do': Terminal }
const GROUP_ICONS: Record<Group,LucideIcon> = { builtin: LayoutTemplate, custom: Layers, cms: Link2, community: MessagesSquare }
const iconFor = (group: Group, item: Item): LucideIcon =>
  (group==='builtin'?BUILTIN_ICONS[item.name]:group==='community'?COMMUNITY_ICONS[item.name]:undefined) ?? GROUP_ICONS[group]

export function DrawerSceneEntry({model, show}:{model:Model;show:()=>void}) {
  return <div className="drawer-scenes-entry">
    <button type="button" data-scene-trigger data-tour="preset-switcher" onClick={show} aria-label={'全部场景，当前：'+model.activeName}>
      <LayoutTemplate size={17}/><span><small>场景</small><strong title={model.activeName}>{model.activeName}</strong></span><ChevronRight size={16}/>
    </button>
  </div>
}

/** A navigation destination inside the existing drawer; no second portal or backdrop. */
export function DrawerScenes({model, back, close, backRef}:{model:Model;back:()=>void;close:()=>void;backRef:{current:(()=>void)|null}}) {
  const [query,setQuery]=useState('')
  const [edit,setEdit]=useState<{group:Group;id:string}|null>(null)
  const [name,setName]=useState('')
  const [browserQuery,setBrowserQuery]=useState('')
  const backButton=useRef<HTMLButtonElement>(null)
  const editTrigger=useRef<HTMLButtonElement|null>(null)
  const restoreFocus=useRef(false)
  const endEdit=()=>{restoreFocus.current=true;setEdit(null)}
  useLayoutEffect(()=>{if(!edit&&restoreFocus.current){restoreFocus.current=false;(editTrigger.current?.isConnected?editTrigger.current:backButton.current)?.focus()}},[edit])
  const goBack=()=>{if(edit)endEdit();else back()}
  useLayoutEffect(()=>{backRef.current=goBack;return()=>{backRef.current=null}})
  useLayoutEffect(()=>{backButton.current?.focus()},[])
  const choose=(run?:()=>void)=>{close();run?.()}
  const newsItems=model.cmsActive?model.items.map(i=>({...i,active:false})):model.items
  const groups: [Group,Item[]][]=[['builtin',newsItems.filter(i=>i.builtin)],['custom',newsItems.filter(i=>!i.builtin)],['cms',(model.cmsSites??[]).map(i=>({...i,active:model.cmsActive&&model.activeCmsId===i.id}))],['community',model.siteItems??[]]]
  const total=groups.reduce((sum,[,items])=>sum+items.length,0)
  const entries=groups.map(([group,items])=>({group,items:items.filter(i=>!query.trim()||(i.name+' '+(i.description??'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))}))
  const pick=(group:Group,item:Item)=>choose(()=>{if(group==='community')model.onSelectSite?.(item.id);else if(group==='cms')model.onSelectCms?.(item.id);else model.onSelect(item.id)})
  const row=(group:Group,item:Item)=>{
    const list=groups.find(([g])=>g===group)![1],idx=list.findIndex(i=>i.id===item.id)
    const rename=group==='custom'?model.onRenamePreset:group==='cms'?model.onRenameCms:undefined
    const move=group==='custom'?model.onMovePreset:group==='cms'?model.onMoveCms:undefined
    const editing=edit?.group===group&&edit.id===item.id
    const Icon=iconFor(group,item)
    return <li key={item.id}><div className="scene-line" data-current={Boolean(item.active)}>
      <button type="button" className="scene-choice" title={item.description} aria-current={item.active?'true':undefined} aria-disabled={item.active||undefined} onClick={()=>{if(!item.active) pick(group,item)}}>
        <Icon size={18} aria-hidden/><strong>{item.name}</strong>{item.active&&<Check size={14} aria-hidden className="scene-card-check"/>}
      </button>{(rename||move)&&<button className="scene-more" type="button" aria-expanded={editing} aria-label={'管理 '+item.name} onClick={e=>{editTrigger.current=e.currentTarget;setName(item.name);if(editing)endEdit();else setEdit({group,id:item.id})}}><Ellipsis size={18}/></button>}
    </div>{editing&&<div className="scene-inline-edit">
      {rename&&<form onSubmit={e=>{e.preventDefault();if(name.trim()){rename(item.id,name.trim());endEdit()}}}><input aria-label="新名称" value={name} onChange={e=>setName(e.target.value)}/><button disabled={!name.trim()}>保存</button></form>}
      {move&&<><button type="button" disabled={idx===0} onClick={()=>move(item.id,-1)}>上移</button><button type="button" disabled={idx===list.length-1} onClick={()=>move(item.id,1)}>下移</button></>}
    </div>}</li>
  }
  return <section className="drawer-scenes-page" data-drawer-scenes aria-label="切换场景">
    <header><button type="button" ref={backButton} aria-label={edit?"返回场景列表":"返回侧栏"} onClick={goBack}><ArrowLeft size={20}/></button><div className="scene-panel-title"><h2>切换场景</h2><small title={model.activeName}>当前 · {model.activeName}</small></div><button type="button" aria-label="管理预设" onClick={()=>choose(model.onManage)}><Settings2 size={18}/></button></header>
    {total>7&&<label className="scene-search"><Search size={15}/><input type="search" aria-label="查找场景或站点" placeholder="查找场景或站点" value={query} onChange={e=>{setEdit(null);setQuery(e.target.value)}}/></label>}
    <div className="scene-scroll">
      {entries.filter(g=>g.items.length).map(({group,items})=><section key={group}><h3>{titles[group]}</h3><ul>{items.map(i=>row(group,i))}</ul></section>)}
      {!entries.some(g=>g.items.length)&&<p>没有匹配的场景或站点</p>}
      {!query&&<section className="scene-tools"><h3>管理与工具</h3>{model.onAddCms&&<details><summary>什么是 CMS 站点？</summary><p>CMS 站点有自己的栏目和文章列表。添加站点后，可在这里直接进入；切换不会修改阅读场景中的订阅。</p></details>}
        <button onClick={()=>choose(model.onManage)}>管理预设</button>
        {model.onSites&&<button onClick={()=>choose(model.onSites)}>全部 CMS 站点</button>}
        {model.onAddCms&&<button onClick={()=>choose(model.onAddCms)}>添加 CMS 站点</button>}
        {model.onOpenSettings&&<button onClick={()=>choose(model.onOpenSettings)}>打开设置</button>}
        {model.onOpenBrowser&&<form onSubmit={e=>{e.preventDefault();const q=browserQuery.trim(),engine=loadBrowserSearchEngine();choose(()=>model.onOpenBrowser?.(q?(resolveBrowserAddress(q,engine)||BROWSER_ENGINES[engine].url+encodeURIComponent(q)):undefined))}}><input aria-label="网址或搜索词" placeholder="网址或搜索词" value={browserQuery} onChange={e=>setBrowserQuery(e.target.value)}/><button>打开浏览器</button></form>}
      </section>}
    </div>
  </section>
}
