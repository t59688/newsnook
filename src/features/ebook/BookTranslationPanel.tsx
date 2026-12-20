
import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Columns2, FileText, Globe2, Languages, LockKeyhole, Settings2 } from 'lucide-react'
import { TRANSLATION_LANGUAGES, translationLanguageLabel, translationProviderLabel } from '../translation/config'
import type { TranslationPrefs } from '../translation/types'
import { BookPanel } from './BookPanel'
import type { BookTranslationMode } from './bookTranslationDom'
import type { useBookTranslation } from './useBookTranslation'

type Control=ReturnType<typeof useBookTranslation>
const modes=[
  {id:'original',label:'原文',icon:FileText},
  {id:'compare',label:'双语对照',icon:Columns2},
  {id:'replace',label:'仅译文',icon:Languages},
] as const

export function BookTranslationPanel({control,prefs,fixed,title,onClose,onSettings}:{
  control:Control;prefs:TranslationPrefs;fixed:boolean;title:string;onClose:()=>void;onSettings:()=>void
}){
  const [chooseLanguage,setChooseLanguage]=useState(false)
  const [pending,setPending]=useState<BookTranslationMode|null>(null)
  const {view,current,remote,unavailable}=control
  const status=current?.status
  const lang=translationLanguageLabel(view.language)
  const same=prefs.sourceLanguage===view.language
  const shown=chooseLanguage?'目标语言':fixed?'本页译文':'沉浸式翻译'
  const isActive=view.mode!=='original'
  const select=(mode:BookTranslationMode)=>{
    if(mode==='original'){setPending(null);control.setMode('original');onClose();return}
    if(remote&&!control.permitted){setPending(mode);return}
    control.setMode(mode)
    if(!fixed)onClose()
  }

  return <BookPanel title={shown} className="bk-reader-tools-panel bk-translation-panel" onClose={onClose}
    leading={<Languages size={20}/>} detail={fixed&&!chooseLanguage?title:undefined}>
    {chooseLanguage?<div className="bk-translation-picker">
      <button className="bk-translation-back" onClick={()=>setChooseLanguage(false)}><ArrowLeft size={16}/>返回译读</button>
      <div role="group" aria-label="目标语言">
        {TRANSLATION_LANGUAGES.map(({id,label,shortLabel})=><button key={id} type="button" disabled={id===prefs.sourceLanguage}
          className="bk-translation-option" aria-pressed={id===view.language} onClick={()=>{if(id!==view.language)control.setLanguage(id);setPending(null);setChooseLanguage(false)}}>
          <span className="bk-translation-code">{shortLabel}</span><strong>{label}</strong>{id===view.language&&<Check size={17}/>}
        </button>)}
      </div>
    </div>:<>
      <div className="bk-translation-language">
        <span><small>原文语言</small><strong>{translationLanguageLabel(prefs.sourceLanguage)}</strong></span>
        <ArrowRight size={17} aria-hidden/>
        <button className="bk-translation-target" onClick={()=>setChooseLanguage(true)}>
          <span><small>译成</small><strong>{lang}</strong></span><ChevronRight size={17}/>
        </button>
      </div>
      <div className="bk-translation-meta">
        <span>{remote?<Globe2 size={14}/>:<LockKeyhole size={14}/>} {translationProviderLabel(prefs.provider)}</span>
        <button onClick={onSettings}><Settings2 size={15}/>翻译设置</button>
      </div>
      {!fixed&&<div className="bk-translation-modes" role="group" aria-label="译读方式">
        {modes.map(({id,label,icon:Icon})=><button key={id} type="button" aria-pressed={(pending??view.mode)===id}
          disabled={id!=='original'&&(unavailable||same)} onClick={()=>select(id)}><Icon size={17}/>{label}</button>)}
      </div>}
      {fixed&&!isActive&&!pending&&<p className="bk-tool-help bk-translation-context">译文独立呈现，保留原稿排版。</p>}
      {same&&<p className="bk-translation-message">请选择与原文不同的目标语言。</p>}
      {unavailable&&<p className="bk-translation-message">当前安装包不含本地翻译。可在翻译设置中选择已配置的服务。</p>}
      {!unavailable&&!same&&fixed&&!isActive&&!pending&&<button className="bk-tool-primary bk-translate-page" onClick={()=>select('compare')}>翻译本页<ArrowRight size={18} aria-hidden/></button>}
      {pending&&<div className="bk-translation-consent">
        <Globe2 size={18} aria-hidden/>
        <div><strong>使用联网翻译</strong><p>本次阅读中，读到的{fixed?'页面':'页面或章节'}文字将发送给 {translationProviderLabel(prefs.provider)}。原文件、图片和标记保留在设备上。</p>
          <button className="bk-tool-primary" onClick={()=>{control.setMode(pending);setPending(null);if(!fixed)onClose()}}>同意并翻译<ArrowRight size={17} aria-hidden/></button></div>
      </div>}
      {isActive&&!pending&&<div className="bk-translation-result">
        <div className="bk-translation-status" role="status">
          {status==='ready'?<><Check size={15}/>译文就绪</>:status==='empty'?'本处没有可提取的文字。':
            status==='error'?'部分文字待翻译':<><span className="bk-spinner" aria-hidden/>翻译中{current?.total?' · '+current.completed+' / '+current.total:''}</>}
        </div>
        {current?.error&&<div className="bk-translation-error"><p>{current.error}</p><button className="bk-btn" onClick={control.retry}>重试</button></div>}
        {fixed&&current?.placement==='sheet'&&current.translations.filter(Boolean).length>0&&
          <div className="bk-translation-sheet-text" lang={view.language}>
            {current.translations.map((text,i)=>text?<p key={i} dir="auto">{text}</p>:null)}
          </div>}
        {fixed&&status==='empty'&&<p className="bk-translation-description">扫描页与图片按原版阅读。</p>}
        {fixed&&<button className="bk-translation-back" onClick={()=>{control.setMode('original');onClose()}}>关闭译读</button>}
      </div>}
    </>}
  </BookPanel>
}
