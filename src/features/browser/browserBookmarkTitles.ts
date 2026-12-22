import { Capacitor, registerPlugin } from '@capacitor/core'
import { parseHTML } from 'linkedom'
import { mapConcurrent } from '../../lib/asyncPool'
import { decodeResponseBytes } from '../../lib/textEncoding'
import type { BrowserBookmark } from './browserBookmarkLibrary'

const MAX_HEAD_BYTES = 96 * 1024
const TIMEOUT_MS = 8000
const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i
const INTERSTITIAL_TITLE = /^(?:just a moment|attention required|access denied|verify (?:you|that)|captcha|request blocked|please wait|403(?: forbidden)?|404(?: not found)?|502(?: bad gateway)?|503(?: service unavailable)?|访问受限|禁止访问|安全验证|人机验证|请稍候|登录(?:页面|中心)?|sign in|log in)(?:[\s.。…!！]|$)/i

interface NativeTitleHead {
  bookmarkTitleHead(input: { url: string; requestId: string }): Promise<{ data?: string; contentType?: string }>
  cancelBookmarkTitleHead(input: { requestId: string }): Promise<void>
}

const NativeTitleHttp = registerPlugin<NativeTitleHead>('ProxiedHttp')

type Snapshot = Pick<BrowserBookmark, 'url' | 'title' | 'time'>
export type BookmarkTitleResult = Snapshot & (
  { status: 'updated'; newTitle: string } | { status: 'unchanged' | 'unavailable' }
)

const abortError = () => new DOMException('已停止刷新', 'AbortError')

function cleanTitle(value: string | null | undefined) {
  const clean = value?.replace(/[\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/gu, ' ').trim()
  return clean && !INTERSTITIAL_TITLE.test(clean) ? [...clean].slice(0, 160).join('') : undefined
}

export function titleFromBookmarkHead(html: string): string | undefined {
  // Limit metadata parsing to the actual head, and never mount or execute HTTP content.
  const body = html.slice(0, MAX_HEAD_BYTES).search(/<body\b/i)
  const candidate = body < 0 ? html.slice(0, MAX_HEAD_BYTES) : html.slice(0, body)
  const { document } = parseHTML(candidate)
  const root = document.querySelector('head') ?? document
  if (root.querySelector('meta[http-equiv="refresh" i]')) return undefined
  const title = root.querySelector('title')?.textContent?.trim()
  if (title && INTERSTITIAL_TITLE.test(title)) return undefined
  return cleanTitle(title) || cleanTitle(root.querySelector('meta[property="og:title" i]')?.getAttribute('content'))
}

async function webHead(response: Response, signal: AbortSignal): Promise<string | undefined> {
  const type = response.headers.get('Content-Type') ?? ''
  if (!response.ok || (type && !HTML_TYPE.test(type)) || !response.body) return undefined
  const reader = response.body.getReader()
  const buffer = new Uint8Array(MAX_HEAD_BYTES)
  let written = 0
  try {
    while (written < buffer.length && !signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, buffer.length - written)
      buffer.set(chunk, written)
      written += chunk.length
    }
    return signal.aborted ? undefined : decodeResponseBytes(buffer.subarray(0, written), type)
  } finally {
    // The browser need not finish downloading the remaining page.
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

interface ReadOptions {
  native?: boolean
  fetcher?: typeof globalThis.fetch
}

let requestSequence = 0

/** No account cookies, WebView scripts, browsing-history entry or NewsNook service proxy. */
export async function readBookmarkTitle(address: string, caller: AbortSignal, options?: ReadOptions): Promise<string | undefined> {
  let url: URL
  try { url = new URL(address) } catch { return undefined }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return undefined
  if (caller.aborted) throw abortError()
  url.hash = ''
  const request = new AbortController()
  const cancel = () => request.abort()
  caller.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, TIMEOUT_MS)
  try {
    let head: string | undefined
    if (options?.native ?? Capacitor.getPlatform() === 'android') {
      const requestId = Date.now().toString(36) + '-' + (++requestSequence).toString(36)
      const stop = () => { void NativeTitleHttp.cancelBookmarkTitleHead({ requestId }).catch(() => undefined) }
      request.signal.addEventListener('abort', stop, { once: true })
      try {
        const response = await NativeTitleHttp.bookmarkTitleHead({ url: url.href, requestId })
        if (response.data && !request.signal.aborted) {
          const bytes = Uint8Array.from(atob(response.data), char => char.charCodeAt(0))
          head = decodeResponseBytes(bytes, response.contentType)
        }
      } finally { request.signal.removeEventListener('abort', stop) }
    } else {
      const response = await (options?.fetcher ?? globalThis.fetch)(url.href, {
        signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Accept: 'text/html,application/xhtml+xml;q=0.9' },
      })
      head = await webHead(response, request.signal)
    }
    return head && !request.signal.aborted ? titleFromBookmarkHead(head) : undefined
  } catch (error) {
    if (caller.aborted) throw abortError()
    // Access denials, timeouts and sites that only expose an authenticated or
    // script-rendered title keep the user's existing bookmark title.
    throw error
  } finally {
    clearTimeout(timer)
    caller.removeEventListener('abort', cancel)
  }
}

export async function refreshBookmarkTitles(
  selected: readonly Snapshot[],
  read: (url: string, signal: AbortSignal) => Promise<string | undefined>,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<BookmarkTitleResult[]> {
  const unique = [...new Map(selected.map(item => [item.url, item])).values()]
  let done = 0
  return mapConcurrent(unique, 3, async item => {
    let result: BookmarkTitleResult = { ...item, status: 'unavailable' }
    try {
      const title = cleanTitle(await read(item.url, signal))
      if (title) result = title === item.title ? { ...item, status: 'unchanged' }
        : { ...item, status: 'updated', newTitle: title }
    } catch { /* Keep the old title for this one item. */ }
    return result
  }, signal, () => {
    done++
    if (!signal.aborted) onProgress(done, unique.length)
  })
}
