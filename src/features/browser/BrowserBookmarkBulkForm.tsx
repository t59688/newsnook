import { useId, useMemo, useState, type FormEvent } from 'react'
import { Check, ClipboardList, CircleAlert, Minus } from 'lucide-react'
import { previewBulkBookmarks, type BrowserBookmarkLibrary, type BulkBookmarkStatus } from './browserBookmarkLibrary'

const STATUS_TEXT: Record<BulkBookmarkStatus, string> = {
  ready: '待添加',
  existing: '已收藏',
  duplicate: '重复',
  invalid: '网址无效',
  capacity: '书签已满',
}
const INITIAL_PREVIEW = 6

interface Props {
  library: BrowserBookmarkLibrary
  value: string
  onChange: (value: string) => void
  onSave: (readyCount: number, skippedCount: number) => void
}

export function BrowserBookmarkBulkForm({ library, value, onChange, onSave }: Props) {
  const inputId = useId()
  const [expanded, setExpanded] = useState(false)
  const { items, readyCount, tooLong, overflow } = useMemo(() => previewBulkBookmarks(library, value), [library, value])
  const skipped = items.length - readyCount + overflow
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (readyCount) onSave(readyCount, skipped)
  }
  return <form className="browser-bookmark-form browser-bookmark-bulk" onSubmit={submit}>
    <label htmlFor={inputId}>网址列表</label>
    <textarea autoFocus data-field-focus id={inputId} aria-label="网址列表" aria-describedby={inputId + '-help'}
      value={value} rows={4} spellCheck={false} autoCapitalize="off" autoCorrect="off"
      placeholder={'news.example.com\nhttps://books.example.com'}
      onChange={event => onChange(event.currentTarget.value)} />
    <p id={inputId + '-help'} className="browser-bookmark-field-hint">支持换行、逗号、分号、顿号、竖线，也可直接粘贴连续的 http(s) 网址。未填写协议的网址默认使用 HTTPS。</p>
    {tooLong && <p className="browser-bookmark-bulk-error" role="alert">粘贴内容太长，请分几次添加。</p>}
    {items.length > 0 && <section className="browser-bookmark-preview" aria-label="待添加书签">
      <div className="browser-bookmark-preview-head">
        <ClipboardList size={17} aria-hidden="true"/>
        <strong>添加预览</strong>
        <span role="status">{readyCount} 条可添加{skipped ? ' · ' + skipped + ' 条跳过' : ''}</span>
      </div>
      <ul aria-label="网址识别结果">
        {items.slice(0, expanded ? items.length : INITIAL_PREVIEW).map((item, index) => {
          const Icon = item.status === 'ready' ? Check : item.status === 'invalid' || item.status === 'capacity' ? CircleAlert : Minus
          return <li key={index} data-status={item.status}>
            <Icon size={15} aria-hidden="true"/>
            <span title={item.url ?? item.input}>{item.url ?? item.input}</span>
            <small>{STATUS_TEXT[item.status]}</small>
          </li>
        })}
      </ul>
      {items.length > INITIAL_PREVIEW && <button type="button" className="browser-text-button browser-bookmark-preview-more"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起列表' : '查看全部 ' + items.length + ' 条'}
      </button>}
      {overflow > 0 && <p className="browser-bookmark-field-hint">单次最多识别 500 条，剩余 {overflow} 条可分批添加。</p>}
    </section>}
    <button type="submit" className="browser-action-button browser-action-primary" disabled={readyCount === 0}>
      {readyCount > 0 ? '添加 ' + readyCount + ' 条书签' : '添加书签'}
    </button>
  </form>
}
