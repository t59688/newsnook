import { articleRelativeTime } from '../lib/time'
import type { Article } from '../lib/types'

/** A synchronous, inexpensive first-frame surface for article navigation. */
export function ReaderEntranceShell({ article, onBack, shared = false }: {
  article: Article
  onBack: () => void
  shared?: boolean
}) {
  return (
    <div role="status" aria-label="正在打开文章" className="absolute inset-0 z-30 bg-ink"
      style={{ paddingTop: 'var(--sat)' }}>
      <header className="editorial-reader-toolbar pt-1 pb-1 border-b border-haze/30">
        <div className="page-x lg:px-8 max-w-4xl mx-auto flex items-center gap-2">
          <button type="button" onClick={onBack} aria-label="返回文章列表"
            className="flex h-9 w-9 shrink-0 items-center justify-center text-paper">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5m7 7-7-7 7-7" />
            </svg>
          </button>
          <span className="min-w-0 truncate font-mono text-[10px] text-paper-faint">{article.sourceName}</span>
        </div>
      </header>
      <div className="editorial-reader-column mx-auto w-full max-w-3xl lg:max-w-4xl">
        <div className="editorial-reader-heading page-x lg:px-8 pt-4">
          <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-cinnabar-fg">
            <span className="h-px w-5 bg-cinnabar" aria-hidden />
            {articleRelativeTime(article)}
          </span>
          <h1 className="reader-title mt-3 text-paper">{article.title}</h1>
          <p className="mt-7 font-mono text-[11px] text-paper-faint">
            {shared ? '正在打开分享的文章…' : '正在准备阅读页面…'}
          </p>
          <div className="mt-5 space-y-3.5" aria-hidden="true">
            {[96, 83, 91, 67].map(width => (
              <div key={width} className="h-3 rounded-full bg-paper/10" style={{ width: `${width}%` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
