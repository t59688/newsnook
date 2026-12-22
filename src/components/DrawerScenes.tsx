import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft, BookOpen, ChevronRight, Clapperboard, Cpu, Ellipsis, FlaskConical, Globe,
  Layers, LayoutTemplate, MessagesSquare, Newspaper, Plus, Rss, Search,
  Sparkles, Terminal, TrendingUp, type LucideIcon,
} from 'lucide-react'
import type { PresetSwitcherProps } from './PresetSwitcher'
import { CmsStarterPanel } from './CmsStarterPanel'
import { CmsSiteMenu } from './CmsSiteMenu'
import { CmsHelpDialog } from './CmsHelpDialog'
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
const GROUP_ICONS: Record<Group,LucideIcon> = { builtin: LayoutTemplate, custom: Layers, cms: Rss, community: MessagesSquare }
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
  const [cmsHelpOpen, setCmsHelpOpen] = useState(false)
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
  const search = query.trim().toLocaleLowerCase()
  const matches = (value: string) => !search || value.toLocaleLowerCase().includes(search)
  const entries = groups.map(([group, items]) => ({
    group, items: items.filter(item => matches(item.name + ' ' + (item.description ?? ''))),
  }))
  const starterItems = model.cmsStarters?.filter(item => matches(item.name + ' ' + item.domain + ' ' + item.description))
  const hasCmsGuide = Boolean(model.cmsStarters?.length && model.onToggleCmsStarter)
  const pick=(group:Group,item:Item)=>choose(()=>{if(group==='community')model.onSelectSite?.(item.id);else if(group==='cms')model.onSelectCms?.(item.id);else model.onSelect(item.id)})
  const row=(group:Group,item:Item)=>{
    const list=groups.find(([g])=>g===group)![1],idx=list.findIndex(i=>i.id===item.id)
    const rename=group==='custom'?model.onRenamePreset:group==='cms'?model.onRenameCms:undefined
    const move=group==='custom'?model.onMovePreset:group==='cms'?model.onMoveCms:undefined
    const editing=edit?.group===group&&edit.id===item.id
    const Icon=iconFor(group,item)
    // 报刊索引行：印面图标位 + 名称；当前行靠描边+底色+印面变色，不另加文字印记。
    const display = item.name
    return <li key={item.id}><div className="scene-line" data-current={Boolean(item.active)}>
      <button type="button" className="scene-choice" title={item.description??item.name} aria-current={item.active?'true':undefined} aria-disabled={item.active||undefined} onClick={()=>{if(!item.active) pick(group,item)}}>
        <span className="scene-slot"><Icon size={14} aria-hidden/></span>
        <span className="scene-text"><strong>{display}</strong></span>
      </button>{group!=='cms'&&(rename||move)&&<button className="scene-more" type="button" aria-expanded={editing} aria-label={'管理 '+item.name} onClick={e=>{editTrigger.current=e.currentTarget;setName(item.name);if(editing)endEdit();else setEdit({group,id:item.id})}}><Ellipsis size={16} aria-hidden/></button>}
    </div>{editing&&<div className="scene-inline-edit">
      {rename&&<form onSubmit={e=>{e.preventDefault();if(name.trim()){rename(item.id,name.trim());endEdit()}}}><input aria-label="新名称" value={name} onChange={e=>setName(e.target.value)}/><button disabled={!name.trim()}>保存</button></form>}
      {move&&<><button type="button" disabled={idx===0} onClick={()=>move(item.id,-1)}>上移</button><button type="button" disabled={idx===list.length-1} onClick={()=>move(item.id,1)}>下移</button></>}
    </div>}</li>
  }
  return <section className="drawer-scenes-page" data-drawer-scenes aria-label="切换场景">
    <header><button type="button" ref={backButton} aria-label={edit?"返回场景列表":"返回侧栏"} onClick={goBack}><ArrowLeft size={20}/></button><div className="scene-panel-title"><h2>切换场景</h2><small title={model.activeName}>当前 · {model.activeName}</small></div></header>
    {total>7&&<label className="scene-search"><span className="scene-slot scene-search-slot"><Search size={14} aria-hidden/></span><input type="search" aria-label="查找场景或站点" placeholder="查找场景或站点" value={query} onChange={e=>{setEdit(null);setQuery(e.target.value)}}/></label>}
    <div className="scene-scroll">
      {/* CMS 组＝分类广告栏：双 kicker 规 + 盒装边界，与场景索引明确区隔 */}
      {entries.map(({group,items})=>{
        if (group === 'cms') {
          if (!items.length && !starterItems?.length && (!model.onAddCms || search)) return null
          return <section key={group} className="scene-box">
            <h3 className="scene-kicker-double">
              <span>{titles[group]}</span><i className="scene-kicker-rule" aria-hidden/>
              <em className="scene-kicker-count">{items.length}</em>
              {hasCmsGuide ? <CmsSiteMenu
                onAdd={model.onAddCms && (() => choose(model.onAddCms))}
                onHelp={() => setCmsHelpOpen(true)}
              /> : model.onAddCms && <button type="button" className="scene-kicker-add" aria-label="添加 CMS 站点" onClick={() => choose(model.onAddCms)}><Plus size={14} aria-hidden/></button>}
            </h3>
            {starterItems?.length && model.onToggleCmsStarter ? (
              <CmsStarterPanel
                items={starterItems}
                defaultExpanded={!items.length}
                onToggle={model.onToggleCmsStarter}
                onOpenSite={model.onSelectCms && ((id) => choose(() => model.onSelectCms?.(id)))}
              />
            ) : null}
            {items.length ? <ul>{items.map(i => row(group, i))}</ul> : !hasCmsGuide ? (
              <div className="scene-empty-inline">
                <p>还没有 CMS 站点</p>
                <p className="scene-empty-inline-note">添加一个站点，即可在场景中直接浏览栏目。</p>
                {model.onAddCms && <button type="button" onClick={() => choose(model.onAddCms)}><Plus size={13} aria-hidden/>添加 CMS 站点</button>}
              </div>
            ) : null}
          </section>
        }
        return items.length?<section key={group}><h3><span>{titles[group]}</span><i className="scene-kicker-rule" aria-hidden/><em className="scene-kicker-count">{items.length}</em></h3><ul>{items.map(i=>row(group,i))}</ul></section>:null
      })}
      {!entries.some(g=>g.items.length) && !starterItems?.length &&<div className="scene-empty"><p>没有匹配的场景或站点</p>{query.trim()&&<button type="button" onClick={()=>setQuery('')}>清除搜索</button>}</div>}
      {/* 侧边栏模式的场景层不放管理与工具区块（标准模式的 PresetSwitcher 面板仍保留）；
          这些动作在侧边栏模式下另有入口：偏好与设置 / CMS 站点 tile / 打开网页盒。 */}
      {/* 网页功能独立盒装：下划线输入 + 朱砂文字按钮，与场景索引都区隔 */}
      {model.onOpenBrowser&&<section className="scene-box scene-desk"><h3 className="scene-kicker-double"><span>打开网页</span><i className="scene-kicker-rule" aria-hidden/></h3>
        <form className="scene-tool-form" onSubmit={e=>{e.preventDefault();const q=browserQuery.trim(),engine=loadBrowserSearchEngine();choose(()=>model.onOpenBrowser?.(q?(resolveBrowserAddress(q,engine)||BROWSER_ENGINES[engine].url+encodeURIComponent(q)):undefined))}}><input aria-label="网址或搜索词" placeholder="网址或搜索词" value={browserQuery} onChange={e=>setBrowserQuery(e.target.value)}/><button>打开浏览器</button></form>
        <p className="scene-desk-note">按当前浏览器引擎解析，离开 App 后在浏览器打开。</p>
      </section>}
    </div>
    <CmsHelpDialog open={cmsHelpOpen} onClose={() => setCmsHelpOpen(false)}
      onAddCms={model.onAddCms && (() => choose(model.onAddCms))} />
  </section>
}
