export const DEFERRED_SRC_ATTR = 'data-deferred-src'
export const DEFERRED_POSTER_ATTR = 'data-deferred-poster'
export const DEFERRED_LOAD_TIMEOUT_MS = 20_000

export const DEFERRED_LABEL_IDLE = '点击加载图片'
export const DEFERRED_LABEL_LOADING = '加载中…'
export const DEFERRED_LABEL_FAILED = '加载失败，点击重试'
export const DEFERRED_LABEL_TIMEOUT = '加载超时，点击重试'

export type DeferredHostPhase = 'idle' | 'loading' | 'failed' | 'timeout'

export function deferredHostLabel(phase: DeferredHostPhase): string {
  switch (phase) {
    case 'loading':
      return DEFERRED_LABEL_LOADING
    case 'failed':
      return DEFERRED_LABEL_FAILED
    case 'timeout':
      return DEFERRED_LABEL_TIMEOUT
    default:
      return DEFERRED_LABEL_IDLE
  }
}

export function applyDeferredHostPhase(host: Element, phase: DeferredHostPhase): void {
  host.classList.toggle('is-loading', phase === 'loading')
  host.classList.toggle('is-failed', phase === 'failed' || phase === 'timeout')
  host.classList.toggle('ink-shimmer', phase === 'loading')
  const label = host.querySelector('.reader-deferred-label')
  if (label) label.textContent = deferredHostLabel(phase)
}

