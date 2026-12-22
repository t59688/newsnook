import { normalizeBrowserVisits, type BrowserVisit } from './browserHistory'

export const BOOKMARK_LIMIT = 500
export const BULK_BOOKMARK_TEXT_LIMIT = 60_000
const BARE_ADDRESS = /^(?:(?:[^\s./?#:@[\]\\,]+\.)+[^\s./?#:@[\]\\,]+|localhost|\[[0-9a-f:.]+\])(?=[:/?#]|$)/i
const MAX_ADDRESS_LENGTH = 8192
const WEB_SCHEME = /^https?:\/\//i
const EXPLICIT_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i

export function parseBookmarkAddress(raw: string): BrowserVisit | undefined {
  const address = raw.trim()
  if (!address || address.length > MAX_ADDRESS_LENGTH || /[\s\\]/.test(address)) return undefined
  for (let i = 0; i < address.length; i++) {
    const code = address.charCodeAt(i)
    if (code < 32 || code === 127) return undefined
  }
  if (!WEB_SCHEME.test(address) && (!BARE_ADDRESS.test(address) || EXPLICIT_SCHEME.test(address))) return undefined
  return normalizeBrowserVisits([{ url: WEB_SCHEME.test(address) ? address : 'https://' + address, title: '', time: 0 }])[0]
}

export function splitBookmarkInput(text: string): string[] {
  const result: string[] = []
  const push = (value: string) => { if (value.trim()) result.push(value.trim()) }
  for (const line of text.split(/[\r\n，]+/)) {
    const parts = line.split(',')
    const hasPath = (value: string) => /[/?#]/.test(value.trim().replace(WEB_SCHEME, ''))
    let pending = parts[0]
    let commaMayBeData = hasPath(pending)
    for (let index = 1; index < parts.length; index++) {
      const part = parts[index]
      const address = part.trim()
      // Keep commas in paths and query values unless the next field clearly
      // starts another address or the separator has surrounding whitespace.
      if (commaMayBeData && address && !/\s$/.test(parts[index - 1]) && !/^\s/.test(part)
        && !EXPLICIT_SCHEME.test(address) && !BARE_ADDRESS.test(address)) {
        pending += ',' + part
      } else {
        push(pending)
        pending = part
        commaMayBeData = hasPath(part)
      }
    }
    push(pending)
  }
  return result
}
