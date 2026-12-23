import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, Check, Copy, LoaderCircle, Pencil, Search, X } from 'lucide-react'
import { browserSearchProviders, type BrowserSearchCategory } from './browserSearchCatalog'
import { BROWSER_ENGINES, type BrowserSearchChoice } from './browserPreferences'
import type { BrowserVisit } from './browserHistory'
import { BrowserIconButton, BrowserPrivateNotice, BrowserSiteIcon, BrowserStatusBanner } from './BrowserPrimitives'
import { useBrowserDialogFocus } from './useBrowserDialogFocus'

const categories = ['常用', '搜索', 'AI', '学术'] as const

export function BrowserSearchPanel({
  current, initialValue, engine, pending, error, onClose, onOpen, onCopy, onEngineChange, privateMode = false,
  placement = 'top',
}: {
  current: string; initialValue: string; engine: BrowserSearchChoice; history?: BrowserVisit[]
  pending: boolean; error: string; onClose: () => void
  onOpen: (value: string) => Promise<boolean>; onCopy: (value: string) => void
  onEngineChange: (id: BrowserSearchChoice) => boolean | Promise<boolean>; privateMode?: boolean
  placement?: 'top' | 'bottom'
}) {
  const section = useBrowserDialogFocus<HTMLElement>()
  const [value, setValue] = useState(initialValue)
  const [category, setCategory] = useState<BrowserSearchCategory>('常用')
  const [opening, setOpening] = useState(false)
  const [selectingEngine, setSelectingEngine] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(false)
  const draftRevision = useRef(0)
  const submitting = useRef(false)
  const savingEngine = useRef(false)
  const id = useId()
  const busy = pending || opening || selectingEngine
  const providers = browserSearchProviders(category)
  const hasSelectedProvider = providers.some(provider => provider.id === engine)
  useEffect(() => {
    mounted.current = true
    return () => {mounted.current = false}
  }, [])
  const changeValue = (next: string) => {
    draftRevision.current++
    setValue(next)
    if (submitError) setSubmitError('')
  }
  const fillAddress = (target: string) => {
    changeValue(target)
    input.current?.focus()
    input.current?.select?.()
    try { input.current?.setSelectionRange?.(0, target.length) } catch {}
  }
  const query = value.trim()
  useEffect(() => {
    input.current?.focus()
    if (initialValue && input.current) {
      input.current.select?.()
      try { input.current.setSelectionRange?.(0, input.current.value.length) } catch {}
    }
  }, [initialValue])

  const submit = async (destination: string) => {
    if (pending || submitting.current || savingEngine.current) return
    submitting.current = true
    setOpening(true)
    setSubmitError('')
    const revision = draftRevision.current
    try {
      const opened = await onOpen(destination)
      if (opened && mounted.current && draftRevision.current === revision) {
        input.current?.blur()
        onClose()
      }
    } catch (cause) {
      if (mounted.current) setSubmitError(cause instanceof Error ? cause.message : '无法打开网页，请重试')
    } finally {
      submitting.current = false
      if (mounted.current) setOpening(false)
    }
  }

  async function chooseEngine(next: BrowserSearchChoice, restoreInput = true) {
    if (busy || savingEngine.current) return
    if (restoreInput) input.current?.focus({preventScroll: true})
    if (next === engine) return
    savingEngine.current = true
    setSelectingEngine(true)
    setSubmitError('')
    try {
      const saved = await onEngineChange(next)
      if (!saved && mounted.current) setSubmitError('搜索引擎未保存，请重试')
    } catch (cause) {
      if (mounted.current) setSubmitError(cause instanceof Error ? cause.message : '搜索引擎未保存，请重试')
    } finally {
      savingEngine.current = false
      if (mounted.current) {
        setSelectingEngine(false)
        if (restoreInput) input.current?.focus({preventScroll: true})
      }
    }
  }

  function moveEngine(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (busy) return
    let next: number
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % providers.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + providers.length) % providers.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = providers.length - 1
    else return
    event.preventDefault()
    void chooseEngine(providers[next].id, false)
    event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }

  function moveCategory(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % categories.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + categories.length) % categories.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = categories.length - 1
    else return
    event.preventDefault()
    setCategory(categories[next])
    event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  return <div className="browser-search-backdrop" data-placement={placement} role="presentation" onClick={onClose}>
    <section ref={section} tabIndex={-1} role="dialog" aria-modal="true" aria-label="搜索与地址" aria-busy={busy}
      className="browser-search-sheet" data-placement={placement}
      style={placement === 'bottom' ? {paddingBottom:'var(--sab)'} : {paddingTop:'var(--sat)'}}
      onClick={event => event.stopPropagation()}>
      <form className="browser-search-form" onSubmit={event => {event.preventDefault(); if (query) void submit(value)}}>
        <div className="browser-input-field">
          <Search size={18} strokeWidth={1.9} aria-hidden="true"/>
          <input ref={input} aria-label="搜索或输入网址" value={value} onInput={event => changeValue(event.currentTarget.value)}
            placeholder="搜索或输入网址" enterKeyHint="go" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}/>
          {value && <BrowserIconButton label="清空搜索" onClick={() => {changeValue(''); input.current?.focus()}}><X size={17}/></BrowserIconButton>}
        </div>
        <button type="button" onClick={onClose} className="browser-search-cancel">取消</button>
      </form>
      <div className="browser-search-body">
        <div className="browser-search-content">
          {privateMode && <BrowserPrivateNotice compact/>}
          {(error || submitError) && <BrowserStatusBanner error>{error || submitError}</BrowserStatusBanner>}
          {current && <div className="browser-current-address">
            <button type="button" aria-label={'填入当前网址：' + current} onClick={() => fillAddress(current)}>
              <span className="browser-current-address-tag">当前页面</span>
              <span className="browser-list-title" title={current}>{current}</span>
            </button>
            <div className="browser-current-address-actions">
              <BrowserIconButton label="复制当前网址" onClick={() => onCopy(current)}><Copy size={17}/></BrowserIconButton>
              <BrowserIconButton label="编辑当前网址" onClick={() => fillAddress(current)}><Pencil size={16}/></BrowserIconButton>
            </div>
          </div>}
          {query && <button type="button" disabled={busy} onClick={() => void submit(value)}
            aria-label={'搜索或打开：' + query} className="browser-search-submit">
            <span className="browser-search-submit-icon" aria-hidden="true">
              {busy ? <LoaderCircle size={17} className="browser-loading-icon"/> : <Search size={17} strokeWidth={1.9}/>}
            </span>
            <span className="browser-search-submit-copy">
              <span className="browser-list-title">{value}</span>
              <span className="browser-list-detail">{selectingEngine ? '正在保存搜索引擎…' : busy ? '正在打开…' : '前往网址或使用 ' + BROWSER_ENGINES[engine].name + ' 搜索'}</span>
            </span>
            <ArrowRight size={17} strokeWidth={1.9} className="browser-search-submit-arrow" aria-hidden="true"/>
          </button>}
          <div role="tablist" aria-label="搜索分类" className="browser-search-categories">
            {categories.map((item, index) => <button key={item} id={id + '-tab-' + index} role="tab" type="button"
              aria-selected={category === item} tabIndex={category === item ? 0 : -1} aria-controls={id + '-providers'}
              onClick={() => setCategory(item)} onKeyDown={event => moveCategory(event, index)}>{item}</button>)}
          </div>
          <div id={id + '-providers'} role="tabpanel" aria-labelledby={id + '-tab-' + categories.indexOf(category)}>
            <div role="radiogroup" aria-label="搜索引擎" className="browser-provider-grid">
              {providers.map((provider, index) => {
                const selected = provider.id === engine
                return <button key={provider.id} type="button" role="radio" aria-label={provider.name}
                  aria-checked={selected} tabIndex={selected || !hasSelectedProvider && index === 0 ? 0 : -1}
                  disabled={busy} onMouseDown={event => event.preventDefault()}
                  onClick={() => {void chooseEngine(provider.id)}} onKeyDown={event => moveEngine(event, index)}
                  className="browser-provider" data-default={selected ? 'true' : undefined}>
                  <BrowserSiteIcon url={provider.home} name={provider.name} size="small" allowRemote={!privateMode}/>
                  <span className="browser-provider-name">{provider.name}</span>
                  {selected && <span className="browser-provider-check" aria-hidden="true"><Check size={12} strokeWidth={2.6}/></span>}
                </button>
              })}
            </div>
          </div>
          {!query && <p className="browser-search-hint">默认使用 <strong>{BROWSER_ENGINES[engine].name}</strong> 搜索</p>}
        </div>
      </div>
    </section>
  </div>
}
