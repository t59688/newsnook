import {absoluteUrl} from '../catalogEngine/normalize'

export function siteUrl(raw: string, baseUrl: string): string | undefined {
  const result = absoluteUrl(raw, baseUrl)
  if (!result || new URL(result).origin !== new URL(baseUrl).origin) return undefined
  const parsed = new URL(result)
  if (parsed.username || parsed.password) return undefined
  parsed.hash = ''
  return parsed.href
}

/** Search plans are persisted; dynamic credentials must stay outside that contract. */
export function isSensitiveCatalogField(name: string): boolean {
  return /password|token|csrf|secret|nonce|session|sessid|__proto__|constructor|prototype|^(?:api[_-]?key|auth|authorization|signature|sid)$/i.test(name)
}
export function searchCapabilityUrl(raw: string, baseUrl: string): string | undefined {
  const url = siteUrl(raw, baseUrl)
  if (!url || [...new URL(url).searchParams.keys()].some(isSensitiveCatalogField)) return undefined
  return url
}
