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

function splitGluedWebUrls(segment: string): string[] {
  const parts: string[] = []
  const pattern = /https?:\/\//gi
  let start = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(segment)) !== null) {
    const index = match.index
    if (index === 0) continue
    const prev = segment[index - 1]
    // Keep redirect/archive URLs whose inner http(s):// follows =, &, or /.
    if (prev === '=' || prev === '&' || prev === '/') continue
    const before = segment.slice(start, index).trim()
    if (before) parts.push(before)
    start = index
  }
  const tail = segment.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

function splitBySmartDelimiter(line: string, delimiter: ',' | ';'): string[] {
  const parts = line.split(delimiter)
  if (parts.length === 1) return [line]
  const hasPath = (value: string) => /[/?#]/.test(value.trim().replace(WEB_SCHEME, ''))
  const result: string[] = []
  let pending = parts[0]
  let delimiterMayBeData = hasPath(pending)
  for (let index = 1; index < parts.length; index++) {
    const part = parts[index]
    const address = part.trim()
    // Keep delimiters inside paths and query values unless the next field clearly
    // starts another address or the separator has surrounding whitespace.
    if (delimiterMayBeData && address && !/\s$/.test(parts[index - 1]) && !/^\s/.test(part)
      && !EXPLICIT_SCHEME.test(address) && !BARE_ADDRESS.test(address)) {
      pending += delimiter + part
    } else {
      result.push(pending)
      pending = part
      delimiterMayBeData = hasPath(part)
    }
  }
  result.push(pending)
  return result
}

export function splitBookmarkInput(text: string): string[] {
  const result: string[] = []
  const push = (value: string) => {
    for (const item of splitGluedWebUrls(value)) {
      if (item) result.push(item)
    }
  }
  for (const chunk of text.split(/[\r\n，；、|\t]+/)) {
    for (const commaPart of splitBySmartDelimiter(chunk, ',')) {
      for (const semiPart of splitBySmartDelimiter(commaPart, ';')) {
        push(semiPart)
      }
    }
  }
  return result
}
