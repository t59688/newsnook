import { useEffect, useState } from 'react'
import { BookOpen, Copy, Languages, RefreshCw, Sparkles } from 'lucide-react'
import { loadWikiSettings, lookupEncyclopedia, type WikiEntry } from '../wiki/encyclopedia'
import { createTranslationService } from '../translation/service'
import { translationLanguageLabel, translationProviderLabel } from '../translation/config'
import type { TranslationPrefs } from '../translation/types'
import { BookPanel } from './BookPanel'

export type BookLookupRequest = {
  mode: 'wiki' | 'translate'
  text: string
}

export function BookLookupSheet({
  request,
  translationPrefs,
  onClose,
  onCopy,
  onSettings,
}: {
  request: BookLookupRequest
  translationPrefs: TranslationPrefs
  onClose: () => void
  onCopy: (text: string) => void
  onSettings: () => void
}) {
  const [mode, setMode] = useState<'wiki' | 'translate'>(request.mode)
  const [term, setTerm] = useState(request.text.trim())
  const [wiki, setWiki] = useState<WikiEntry | null>(null)
  const [translated, setTranslated] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    setMode(request.mode)
    setTerm(request.text.trim())
  }, [request])

  useEffect(() => {
    const clean = term.trim()
    if (!clean) return
    const controller = new AbortController()
    setLoading(true)
    setError('')

    if (mode === 'wiki') {
      setWiki(null)
      const settings = loadWikiSettings()
      void lookupEncyclopedia(clean, settings, controller.signal)
        .then((entry) => {
          if (!controller.signal.aborted) setWiki(entry)
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : '百科查询暂不可用。')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    } else {
      setTranslated('')
      const service = createTranslationService(translationPrefs)
      void service
        .translateReadingBlocks(
          [clean],
          {
            sourceLanguage: translationPrefs.sourceLanguage,
            targetLanguage: translationPrefs.targetLanguage,
          },
          {
            signal: controller.signal,
            onBatch: (batch) => {
              if (!controller.signal.aborted && batch[0]?.trim()) {
                setTranslated(batch[0].trim())
              }
            },
          },
          clean,
        )
        .then((res) => {
          if (!controller.signal.aborted) {
            setTranslated(res[0]?.trim() || '')
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : '暂时无法翻译选中内容。')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }

    return () => controller.abort()
  }, [mode, term, translationPrefs, retryKey])

  return (
    <BookPanel
      title={mode === 'wiki' ? '划词百科' : '单句即译'}
      className="bk-reader-tools-panel"
      leading={mode === 'wiki' ? <BookOpen size={19} /> : <Languages size={19} />}
      detail={mode === 'translate' ? `${translationProviderLabel(translationPrefs.provider)} · ${translationLanguageLabel(translationPrefs.targetLanguage)}` : undefined}
      onClose={onClose}
    >
      <div className="bk-lookup">
        <div className="bk-tool-tabs" role="group" aria-label="查询方式" style={{ '--bk-option-count': 2 } as React.CSSProperties}>
          <button type="button" aria-pressed={mode === 'wiki'} onClick={() => setMode('wiki')}>
            <BookOpen size={16} aria-hidden />百科词条
          </button>
          <button type="button" aria-pressed={mode === 'translate'} onClick={() => setMode('translate')}>
            <Sparkles size={16} aria-hidden />即时翻译
          </button>
        </div>

        <blockquote className="bk-lookup-source">{term}</blockquote>

        {loading && (
          <div className="bk-lookup-state" role="status">
            <span className="bk-spinner" aria-hidden />
            <span>{mode === 'wiki' ? '正在检索词条…' : '正在翻译…'}</span>
          </div>
        )}

        {error && !loading && (
          <div className="bk-lookup-error" role="alert">
            <p>{error}</p>
            <div className="bk-form-actions">
              <button type="button" className="bk-btn" onClick={() => setRetryKey((k) => k + 1)}>
                <RefreshCw size={15} />重试
              </button>
              {mode === 'translate' && (
                <button type="button" className="bk-btn" onClick={onSettings}>翻译设置</button>
              )}
            </div>
          </div>
        )}

        {mode === 'wiki' && wiki && !loading && (
          <div className="bk-lookup-wiki">
            <div className="bk-lookup-wiki-head">
              <h3>{wiki.title}</h3>
              {wiki.description && <p className="bk-lookup-desc">{wiki.description}</p>}
            </div>
            <p className="bk-lookup-body">{wiki.summary}</p>
            {wiki.structuredFacts && wiki.structuredFacts.length > 0 && (
              <dl className="bk-lookup-facts">
                {wiki.structuredFacts.slice(0, 6).map((fact, idx) => (
                  <div key={idx}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {wiki.related.length > 0 && (
              <div className="bk-lookup-related">
                {wiki.related.slice(0, 6).map((item) => (
                  <button key={item} type="button" onClick={() => setTerm(item)}>{item}</button>
                ))}
              </div>
            )}
            <div className="bk-form-actions">
              <button type="button" className="bk-btn" onClick={() => onCopy(`${wiki.title}\n${wiki.summary}`)}>
                <Copy size={15} />复制释义
              </button>
            </div>
          </div>
        )}

        {mode === 'translate' && translated && !loading && (
          <div className="bk-lookup-translation">
            <p className="bk-lookup-body">{translated}</p>
            <div className="bk-form-actions">
              <button type="button" className="bk-btn bk-primary" onClick={() => onCopy(translated)}>
                <Copy size={15} />复制译文
              </button>
            </div>
          </div>
        )}
      </div>
    </BookPanel>
  )
}
