import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import { AlignCenter, AlignJustify, AlignLeft, BookOpen, Check, FlipHorizontal2, Focus, Hand, IndentIncrease, Layers, Minus, MoveHorizontal, MoveVertical, Palette, PanelsTopLeft, Plus, ScrollText, Smartphone, Sparkles, Sun, Trash2, Type, Upload, Volume2, WrapText, type LucideIcon } from 'lucide-react'
import { isDarkHexColor, normalizeHexColor, type ReaderPreference, type ReaderSurface } from './model'
import { importCustomFont, listCustomFonts, removeCustomFont, type CustomFontEntry } from './customFonts'

const paperSwatches: readonly { id: Exclude<ReaderSurface, 'app' | 'raised' | 'custom'>; label: string; bg: string; fg: string }[] = [
  { id: 'paper', label: '素纸', bg: '#f7f3e8', fg: '#26211b' },
  { id: 'parchment', label: '羊皮', bg: '#efe4cc', fg: '#2e2318' },
  { id: 'sage', label: '护眼', bg: '#e3ede1', fg: '#1e2b22' },
  { id: 'linen', label: '亚麻', bg: '#ece9e2', fg: '#22211e' },
  { id: 'mist', label: '晴岚', bg: '#e6edf2', fg: '#1e2630' },
  { id: 'slate', label: '暮岩', bg: '#222428', fg: '#d6d2c9' },
  { id: 'oled', label: '墨夜', bg: '#0b0c0e', fg: '#c9c3b8' },
]
const customQuickTints = ['#faf6ee', '#f3e7cf', '#e4efe3', '#e5ebf2', '#262930', '#121316'] as const

type Change=(patch:Partial<ReaderPreference>)=>void
type Choice<T extends string>={id:T;label:string;icon?:LucideIcon}
function ChoiceGroup<T extends string>({label,items,value,onChange,fontSample}:{
  label:string;items:readonly Choice<T>[];value:T;onChange:(choice:T)=>void;fontSample?:boolean
}){
  return <fieldset className="bk-tool-fieldset"><legend>{label}</legend>
    <div className="bk-tool-segments" style={{'--bk-option-count':items.length} as CSSProperties}>
      {items.map(({id,label:caption,icon:Icon})=><button key={id} type="button" aria-pressed={value===id} data-font-sample={fontSample?id:undefined} onClick={()=>onChange(id)}>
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
export function ReaderAppearance({prefs,change,update,pdf,fixed,paged,continuous,fit,zoom,onFit,onZoom,pdfHint}:{
  prefs:ReaderPreference;change:Change;update:Change;pdf:boolean;fixed:boolean;paged:boolean;continuous:boolean;
  fit:'page'|'width';zoom:number;onFit:(fit:'page'|'width')=>void;onZoom:(zoom:number)=>void;pdfHint?:string
}){
  const [tab,setTab]=useState<'layout'|'comfort'>('layout')
  const [customFonts,setCustomFonts]=useState<CustomFontEntry[]>([])
  const [fontError,setFontError]=useState('')
  const fontInput=useRef<HTMLInputElement>(null)
  useEffect(()=>{void listCustomFonts().then(setCustomFonts)},[])
  const handleImportFont=async(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0]
    event.target.value=''
    if(!file)return
    setFontError('')
    try{
      const entry=await importCustomFont(file)
      setCustomFonts(prev=>[entry,...prev])
      change({customFontId:entry.id})
    }catch(err){
      setFontError(err instanceof Error?err.message:'导入字体失败。')
    }
  }
  const handleRemoveFont=async(id:string)=>{
    await removeCustomFont(id)
    setCustomFonts(prev=>prev.filter(item=>item.id!==id))
    if(prefs.customFontId===id)change({customFontId:''})
  }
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
        <fieldset className="bk-tool-fieldset">
          <legend>{fixed?'阅读区背景':'正文背景'}</legend>
          <div className="bk-surface-picker">
            <div className="bk-tool-segments" style={{'--bk-option-count':2} as CSSProperties}>
              <button type="button" aria-pressed={prefs.surface==='app'} onClick={()=>change({surface:'app'})}><PanelsTopLeft size={16} aria-hidden/>应用底色</button>
              <button type="button" aria-pressed={prefs.surface==='raised'} onClick={()=>change({surface:'raised'})}><Layers size={16} aria-hidden/>柔和底色</button>
            </div>
            <div className="bk-paper-swatches" role="group" aria-label="纸张底色预设">
              {paperSwatches.map(item=><button key={item.id} type="button" className="bk-paper-swatch"
                aria-pressed={prefs.surface===item.id} onClick={()=>change({surface:item.id})}>
                <span className="bk-paper-chip" style={{background:item.bg,color:item.fg}}>
                  文{prefs.surface===item.id&&<i className="bk-paper-check" aria-hidden><Check size={11} strokeWidth={2.8}/></i>}
                </span>
                <small>{item.label}</small>
              </button>)}
              <button type="button" className="bk-paper-swatch" aria-pressed={prefs.surface==='custom'}
                onClick={()=>change({surface:'custom'})}>
                <span className="bk-paper-chip bk-paper-custom-chip"
                  style={{background:normalizeHexColor(prefs.customSurface),color:isDarkHexColor(prefs.customSurface)?'#ddd7cc':'#211d18'}}>
                  <Palette size={15} aria-hidden/>
                  {prefs.surface==='custom'&&<i className="bk-paper-check" aria-hidden><Check size={11} strokeWidth={2.8}/></i>}
                </span>
                <small>自定义</small>
              </button>
            </div>
            {prefs.surface==='custom'&&<div className="bk-custom-surface">
              <label className="bk-custom-color-trigger">
                <input type="color" aria-label="自定义阅读底色" value={normalizeHexColor(prefs.customSurface)}
                  onChange={e=>change({surface:'custom',customSurface:e.currentTarget.value})}/>
                <span className="bk-custom-color-dot" style={{background:normalizeHexColor(prefs.customSurface)}} aria-hidden/>
                <code>{normalizeHexColor(prefs.customSurface).toUpperCase()}</code>
              </label>
              <div className="bk-custom-tints" role="group" aria-label="快捷调色">
                {customQuickTints.map(hex=><button key={hex} type="button" className="bk-tint-dot"
                  aria-label={'设为底色 '+hex} aria-pressed={normalizeHexColor(prefs.customSurface)===hex}
                  style={{background:hex}} onClick={()=>change({surface:'custom',customSurface:hex})}/>)}
              </div>
            </div>}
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
          <fieldset className="bk-tool-fieldset">
            <legend>字体</legend>
            <div className="bk-tool-segments" style={{'--bk-option-count':3} as CSSProperties}>
              {([['serif','宋体'],['sans','黑体'],['mono','等宽']] as const).map(([id,caption])=>
                <button key={id} type="button" aria-pressed={!prefs.customFontId&&prefs.font===id} data-font-sample={id}
                  onClick={()=>change({font:id,customFontId:''})}>{caption}</button>)}
            </div>
            <div className="bk-custom-fonts">
              {customFonts.map(item=><div key={item.id} className="bk-custom-font-chip" data-active={prefs.customFontId===item.id}>
                <button type="button" onClick={()=>change({customFontId:item.id})}>{item.name}</button>
                <button type="button" aria-label={'移除字体 '+item.name} onClick={()=>void handleRemoveFont(item.id)}><Trash2 size={13}/></button>
              </div>)}
              <button type="button" className="bk-custom-font-add" onClick={()=>fontInput.current?.click()}><Upload size={13}/>导入字体</button>
              <input ref={fontInput} className="bk-sr" tabIndex={-1} type="file" accept=".ttf,.otf,.woff2,.woff" onChange={e=>void handleImportFont(e)}/>
            </div>
            {fontError&&<p className="bk-tool-help" role="alert">{fontError}</p>}
          </fieldset>
          <div className="bk-tool-adjustments">
            <SettingSlider label="字号" Icon={Type} min={13} max={34} value={prefs.size} onChange={size=>change({size})}/>
            <SettingSlider label="行距" Icon={AlignLeft} min={1.25} max={2.45} step={.05} value={prefs.lineHeight} display={prefs.lineHeight.toFixed(2)} onChange={lineHeight=>change({lineHeight})}/>
            <SettingSlider label="段距" Icon={WrapText} min={.35} max={1.8} step={.05} value={prefs.paragraphSpacing} display={prefs.paragraphSpacing.toFixed(2)} onChange={paragraphSpacing=>change({paragraphSpacing})}/>
            <SettingSlider label="页边" Icon={AlignCenter} min={12} max={58} value={prefs.margin} onChange={margin=>change({margin})}/>
          </div>
          <ChoiceGroup label="对齐方式" items={[{id:'left',label:'左对齐',icon:AlignLeft},{id:'justify',label:'两端对齐',icon:AlignJustify}]} value={prefs.textAlign} onChange={textAlign=>change({textAlign})}/>
          <ChoiceGroup label="繁简转换" items={[{id:'none',label:'原版'},{id:'zh-Hans',label:'转简体'},{id:'zh-Hant',label:'转繁体'}]} value={prefs.chineseVariant} onChange={chineseVariant=>change({chineseVariant})}/>
          <div className="bk-tool-toggles">
            <SettingSwitch label="首行缩进两字" Icon={IndentIncrease} checked={prefs.textIndent} onChange={textIndent=>change({textIndent})}/>
          </div>
        </>}
      </>:<>
        <div className="bk-tool-brightness"><SettingSlider label="阅读亮度" Icon={Sun} min={32} max={100} value={prefs.brightness} display={prefs.brightness+'%'} onChange={brightness=>update({brightness})}/></div>
        <ChoiceGroup label="切换动画" items={[{id:'smooth',label:'轻滑',icon:Sparkles},{id:'off',label:'无动画',icon:BookOpen}]} value={prefs.motion} onChange={motion=>update({motion})}/>
        <ChoiceGroup label="翻页热区" items={[{id:'classic',label:'左退右进',icon:MoveHorizontal},{id:'onehand',label:'单手均前进',icon:Hand}]} value={prefs.tapZone} onChange={tapZone=>update({tapZone})}/>
        <div className="bk-tool-toggles">
          {(continuous||!pdf&&!paged)&&<SettingSwitch label="轻点两侧跳过一屏" Icon={Hand} checked={prefs.tapTurn} onChange={tapTurn=>update({tapTurn})}/>}
          <SettingSwitch label="音量键翻页" Icon={Volume2} checked={prefs.volumeTurn} onChange={volumeTurn=>update({volumeTurn})}/>
          <SettingSwitch label="沉浸底栏显示章节进度" Icon={PanelsTopLeft} checked={prefs.showFooter} onChange={showFooter=>update({showFooter})}/>
          <SettingSwitch label="阅读时保持亮屏" Icon={Smartphone} checked={prefs.keepAwake} onChange={keepAwake=>update({keepAwake})}/>
        </div>
      </>}
    </div>
  </div>
}
