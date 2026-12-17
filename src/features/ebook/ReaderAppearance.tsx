import { useState, type CSSProperties } from 'react'
import { AlignCenter, AlignLeft, BookOpen, FlipHorizontal2, Focus, Hand, Layers, Minus, MoveHorizontal, MoveVertical, Plus, ScrollText, Smartphone, Sparkles, Sun, Type, WrapText, type LucideIcon } from 'lucide-react'
import type { ReaderPreference } from './model'

type Change=(patch:Partial<ReaderPreference>)=>void
type Choice<T extends string>={id:T;label:string;icon?:LucideIcon}
function ChoiceGroup<T extends string>({label,items,value,onChange}:{
  label:string;items:readonly Choice<T>[];value:T;onChange:(choice:T)=>void
}){
  return <fieldset className="bk-tool-fieldset"><legend>{label}</legend>
    <div className="bk-tool-segments" style={{'--bk-option-count':items.length} as CSSProperties}>
      {items.map(({id,label:caption,icon:Icon})=><button key={id} type="button" aria-pressed={value===id} onClick={()=>onChange(id)}>
        {Icon&&<Icon size={17} aria-hidden/>}{caption}
      </button>)}
    </div>
  </fieldset>
}
function SettingSlider({label,Icon,min,max,step,value,display,onChange}:{
  label:string;Icon:LucideIcon;min:number;max:number;step?:number;value:number;display?:string;onChange:(value:number)=>void
}){
  return <label className="bk-tool-slider">
    <span><Icon size={17} aria-hidden/>{label}</span>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value} style={{'--bk-meter':100*(value-min)/(max-min)+'%'} as CSSProperties}
      onChange={e=>onChange(e.currentTarget.valueAsNumber)}/>
    <output>{display??value}</output>
  </label>
}
function SettingSwitch({label,checked,Icon,onChange}:{label:string;checked:boolean;Icon:LucideIcon;onChange:(checked:boolean)=>void}){
  return <label className="bk-tool-switch">
    <span><Icon size={17} aria-hidden/>{label}</span>
    <input aria-label={label} type="checkbox" role="switch" checked={checked} onChange={e=>onChange(e.currentTarget.checked)}/>
    <i aria-hidden/>
  </label>
}
const papers=[
  {id:'auto',caption:'跟随',label:'跟随应用'},{id:'paper',caption:'白纸',label:'白纸'},{id:'sepia',caption:'暖纸',label:'暖纸'},
  {id:'night',caption:'夜读',label:'夜读'},{id:'ink',caption:'墨水',label:'墨水'},
] as const
export function ReaderAppearance({prefs,change,update,pdf,fixed,paged,continuous,fit,zoom,onFit,onZoom,pdfHint}:{
  prefs:ReaderPreference;change:Change;update:Change;pdf:boolean;fixed:boolean;paged:boolean;continuous:boolean;
  fit:'page'|'width';zoom:number;onFit:(fit:'page'|'width')=>void;onZoom:(zoom:number)=>void;pdfHint?:string
}){
  const [tab,setTab]=useState<'layout'|'comfort'>('layout')
  const layout=tab==='layout'
  return <div className="bk-tool-settings">
    <div className="bk-tool-tabs" role="group" aria-label="设置分组">
      <button type="button" aria-pressed={layout} onClick={()=>setTab('layout')}><Layers size={17} aria-hidden/>版式与纸张</button>
      <button type="button" aria-pressed={!layout} onClick={()=>setTab('comfort')}><Sun size={17} aria-hidden/>亮度与手势</button>
    </div>
    <div className="bk-tool-settings-body" key={tab}>
      {layout?<>
        {pdf?<ChoiceGroup label="页面浏览" items={[{id:'continuous',label:'连续滚动',icon:MoveVertical},{id:'single',label:'左右翻页',icon:MoveHorizontal}]} value={prefs.pdfFlow} onChange={pdfFlow=>change({pdfFlow})}/>
          :<ChoiceGroup label="页面浏览" items={[{id:'scroll',label:'纵向滚动',icon:MoveVertical},{id:'page',label:'左右翻页',icon:MoveHorizontal}]} value={prefs.flow} onChange={flow=>change({flow})}/>}
        {pdf&&<section className="bk-tool-option-block">
          <ChoiceGroup label="PDF 排版" items={[{id:'auto',label:'自适应',icon:WrapText},{id:'original',label:'保留原版',icon:ScrollText}]} value={prefs.pdfMode} onChange={pdfMode=>change({pdfMode})}/>
          {pdfHint&&<p className="bk-tool-help">{pdfHint}</p>}
        </section>}
        <fieldset className="bk-tool-fieldset"><legend>{fixed?'阅读区背景':'纸张'}</legend>
          <div className="bk-paper-choices">
            {papers.map(({id,label,caption})=><button key={id} data-paper-choice={id} type="button" aria-pressed={prefs.theme===id} aria-label={label} onClick={()=>change({theme:id})}>
              <span className="bk-paper-chip" aria-hidden>{id==='auto'?<Layers size={18}/>:<span>文</span>}</span>
              <span aria-hidden>{caption}</span>
            </button>)}
          </div>
        </fieldset>
        {fixed?<section className="bk-tool-option-block">
          <ChoiceGroup label="页面缩放" items={[{id:'width',label:'适应宽度',icon:FlipHorizontal2},{id:'page',label:'适应整页',icon:Focus}]} value={fit} onChange={onFit}/>
          <div className="bk-tool-zoom">
            <button type="button" className="bk-icon" aria-label="缩小 PDF" disabled={zoom<=1} onClick={()=>onZoom(zoom-.25)}><Minus size={18} aria-hidden/></button>
            <output aria-label="PDF 缩放比例">{Math.round(zoom*100)}<small>%</small></output>
            <button type="button" className="bk-icon" aria-label="放大 PDF" disabled={zoom>=4} onClick={()=>onZoom(zoom+.25)}><Plus size={18} aria-hidden/></button>
          </div>
        </section>:<>
          <ChoiceGroup label="字体" items={[{id:'serif',label:'宋体'},{id:'sans',label:'黑体'},{id:'mono',label:'等宽'}]} value={prefs.font} onChange={font=>change({font})}/>
          <div className="bk-tool-adjustments">
            <SettingSlider label="字号" Icon={Type} min={13} max={34} value={prefs.size} onChange={size=>change({size})}/>
            <SettingSlider label="行距" Icon={AlignLeft} min={1.25} max={2.45} step={.05} value={prefs.lineHeight} display={prefs.lineHeight.toFixed(2)} onChange={lineHeight=>change({lineHeight})}/>
            <SettingSlider label="页边" Icon={AlignCenter} min={12} max={58} value={prefs.margin} onChange={margin=>change({margin})}/>
          </div>
        </>}
      </>:<>
        <div className="bk-tool-brightness"><SettingSlider label="阅读亮度" Icon={Sun} min={32} max={100} value={prefs.brightness} display={prefs.brightness+'%'} onChange={brightness=>update({brightness})}/></div>
        <ChoiceGroup label="切换动画" items={[{id:'smooth',label:'轻滑',icon:Sparkles},{id:'off',label:'无动画',icon:BookOpen}]} value={prefs.motion} onChange={motion=>update({motion})}/>
        <div className="bk-tool-toggles">
          {(continuous||!pdf&&!paged)&&<SettingSwitch label="轻点两侧跳过一屏" Icon={Hand} checked={prefs.tapTurn} onChange={tapTurn=>update({tapTurn})}/>}
          <SettingSwitch label="阅读时保持亮屏" Icon={Smartphone} checked={prefs.keepAwake} onChange={keepAwake=>update({keepAwake})}/>
        </div>
      </>}
    </div>
  </div>
}
