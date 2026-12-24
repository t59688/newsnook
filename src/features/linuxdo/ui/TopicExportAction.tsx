import { useCallback, useEffect, useId, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor } from '@capacitor/core'
import { CheckCircle2, Download, FileText, Loader2, RotateCcw, Share2, TriangleAlert, X } from 'lucide-react'
import { exportMarkdownFile, saveMarkdownFile } from '../../../lib/articleMarkdown'
import { lockBodyScroll } from '../../../lib/bodyScrollLock'
import { useBrowserDialogFocus } from '../../browser/useBrowserDialogFocus'
import { linuxDoTopics } from '../runtime'
import { prepareLinuxDoMarkdown, type TopicExportProgress } from '../topic/markdownExport'
import type { LinuxDoTopic } from '../types'
import { readableError } from './utils'

type Prepared = Awaited<ReturnType<typeof prepareLinuxDoMarkdown>>
type Phase = 'closed' | 'reading' | 'ready' | 'saving' | 'error'
type Delivery = 'local' | 'share'

export function TopicExportAction({ topic, back, notify, service = linuxDoTopics, save = saveMarkdownFile, share = exportMarkdownFile }: {
  topic: Pick<LinuxDoTopic, 'id' | 'slug' | 'title'>
  back: MutableRefObject<(() => boolean) | null>
  notify: (message: string) => void
  service?: Parameters<typeof prepareLinuxDoMarkdown>[0]
  save?: typeof saveMarkdownFile
  share?: typeof exportMarkdownFile
}) {
  const [phase, setPhase] = useState<Phase>('closed')
  const [progress, setProgress] = useState<TopicExportProgress>({ done: 0, total: 0 })
  const [error, setError] = useState('')
  const [delivery, setDelivery] = useState<Delivery>('local')
  const job = useRef<AbortController | null>(null)
  const file = useRef<Prepared | null>(null)
  const saving = useRef(false)
  const open = phase !== 'closed'
  const dialog = useBrowserDialogFocus<HTMLDivElement>(open)
  const heading = useId()
  const close = useCallback(() => {
    if (saving.current) return
    job.current?.abort(); job.current = null; file.current = null; setPhase('closed')
  }, [])
  useEffect(() => () => { job.current?.abort(); job.current = null; file.current = null }, [])
  useEffect(() => {
    if (!open) return
    const dismiss = () => { close(); return true }
    const unlock = lockBodyScroll()
    back.current = dismiss
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close() } }
    document.addEventListener('keydown', onKey)
    return () => { if (back.current === dismiss) back.current = null; document.removeEventListener('keydown', onKey); unlock() }
  }, [open, back, close])
  async function prepare() {
    job.current?.abort()
    const controller = new AbortController()
    job.current = controller; file.current = null
    setError(''); setProgress({ done: 0, total: 0 }); setPhase('reading')
    try {
      const value = await prepareLinuxDoMarkdown(service, topic, controller.signal, setProgress)
      if (job.current !== controller) return
      file.current = value; setPhase('ready')
    } catch (err) {
      if (job.current !== controller || controller.signal.aborted) return
      setError(readableError(err)); setPhase('error')
    }
  }
  async function deliver(action: Delivery) {
    if (!file.current || saving.current) return
    saving.current = true
    const controller = job.current
    setDelivery(action); setError(''); setPhase('saving')
    try {
      const result = await (action === 'local' ? save : share)(file.current.markdown, file.current.fileName, topic.title)
      if (job.current !== controller) return
      if (result === 'cancelled') { setPhase('ready'); return }
      saving.current = false
      close(); notify(result === 'shared' ? '帖子已分享' : result === 'saved-to-downloads' ? '已保存至 下载/NewsNook' : 'Markdown 已保存')
    } catch (err) {
      if (job.current === controller) { setError(readableError(err)); setPhase('error') }
    } finally { if (job.current === controller) saving.current = false }
  }
  const prepared = file.current
  const canShare = Capacitor.isNativePlatform() || share !== exportMarkdownFile
  return <>
    <button type="button" aria-label="导出帖子为 Markdown" aria-haspopup="dialog" aria-expanded={open}
      className="linuxdo-control linuxdo-export-launch"
      onClick={() => void prepare()}><span><Download size={14} strokeWidth={1.85} aria-hidden/><span>导出</span></span></button>
    {open && createPortal(<div className="linuxdo-export-overlay" data-linuxdo-export-overlay onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={heading} tabIndex={-1}
        className="linuxdo-export-panel" data-linuxdo-export-panel>
        <span className="linuxdo-export-grabber" aria-hidden />
        <header className="linuxdo-export-header">
          <span className="linuxdo-export-icon" aria-hidden><FileText size={22} strokeWidth={1.8}/></span>
          <div className="min-w-0 flex-1"><h2 id={heading}>导出帖子</h2><p>Markdown 文档</p></div>
          <button type="button" aria-label="关闭导出" className="linuxdo-export-close" disabled={phase === 'saving'} onClick={close}><X size={19} strokeWidth={1.7}/></button>
        </header>
        <div className="linuxdo-export-card">
          <div className="linuxdo-export-meta"><span>整帖归档</span><span className="linuxdo-export-format">.MD</span></div>
          <h3>{topic.title}</h3>
          <div className="linuxdo-export-includes">主帖与回复 · 作者 · 点赞与表情 · Boost</div>
          <div className="linuxdo-export-status" role="status" aria-live="polite">
            {phase === 'reading' ? <>
              <div className="linuxdo-export-progress-label"><span><Loader2 className="linuxdo-export-spinner" size={14}/>正在整理楼层</span><span className="tabular-nums">{progress.total ? `${progress.done} / ${progress.total}` : '…'}</span></div>
              {progress.total > 0 && <progress aria-label="整理进度" value={progress.done} max={progress.total}/>}
            </> : phase === 'error' ? <span className="linuxdo-export-error" role="alert"><TriangleAlert size={15} strokeWidth={1.9} aria-hidden/><span>{error}</span></span>
            : <span className="linuxdo-export-ready"><CheckCircle2 size={16} strokeWidth={1.9}/><strong>已整理 {prepared?.count} 个楼层</strong></span>}
          </div>
        </div>
        {!prepared ? <button type="button" className="linuxdo-export-secondary linuxdo-export-full" onClick={() => { if (phase === 'reading') close(); else void prepare() }}>
          {phase === 'reading' ? '取消读取' : <><RotateCcw size={16}/>重新读取</>}
        </button> : <div className={`linuxdo-export-actions${canShare ? '' : ' is-single'}`}>
          <button type="button" className="linuxdo-export-primary" disabled={phase === 'saving'} onClick={() => void deliver('local')}>
            {phase === 'saving' && delivery === 'local' ? <Loader2 className="linuxdo-export-spinner" size={17}/> : <Download size={17} strokeWidth={1.9}/>}
            {phase === 'saving' && delivery === 'local' ? '正在保存' : '保存到本地'}
          </button>
          {canShare && <button type="button" className="linuxdo-export-secondary" disabled={phase === 'saving'} onClick={() => void deliver('share')}>
            {phase === 'saving' && delivery === 'share' ? <Loader2 className="linuxdo-export-spinner" size={17}/> : <Share2 size={17} strokeWidth={1.85}/>}
            分享
          </button>}
        </div>}
      </div>
    </div>, document.body)}
  </>
}
