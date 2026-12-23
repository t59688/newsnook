import type { FrameworkId } from '../../frameworkDetect/types'
import type { CatalogRequest } from '../types'
import { searchCapabilityUrl } from '../context'
import { discoverFormCapabilities } from './forms'
import { discoverLinkControls } from './linkControls'
import type { CatalogCapabilities } from './types'
import { MAX_CONTROLS } from './types'

function structuredSearch(document: Document, baseUrl: string): CatalogRequest | undefined {
  for (const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 12)) {
    const body = script.textContent || ''
    if (body.length > 262144) continue
    try {
      const visit = (value: unknown, depth = 0): CatalogRequest | undefined => {
        if (!value || typeof value !== 'object' || depth > 6) return undefined
        if (Array.isArray(value)) {
          for (const child of value.slice(0, 100)) { const result = visit(child, depth + 1); if (result) return result }
          return undefined
        }
        const record = value as Record<string, unknown>
        if (record['@type'] === 'SearchAction') {
          const target = typeof record.target === 'string' ? record.target : record.target && typeof record.target === 'object' ? (record.target as Record<string, unknown>).urlTemplate : undefined
          const query = typeof record['query-input'] === 'string' ? record['query-input'].match(/(?:^|\s)name=([A-Za-z_][\w-]*)/)?.[1] : undefined
          if (typeof target === 'string' && query && target.includes(`{${query}}`)) {
            const normalizedTarget = target.split(`{${query}}`).join('{query}')
            const url = searchCapabilityUrl(normalizedTarget, baseUrl)
            if (url && !/\{(?!query\})/.test(normalizedTarget)) return { url: url.replace(/%7Bquery%7D/gi, '{query}'), method: 'GET' }
          }
        }
        for (const key of ['@graph', 'potentialAction']) { const result = visit(record[key], depth + 1); if (result) return result }
        return undefined
      }
      const result = visit(JSON.parse(body))
      if (result) return result
    } catch { /* Invalid structured data cannot disable form/link discovery. */ }
  }
  return undefined
}

const DECLARED_ROUTE_MAP_RE = /(?:\\?"|')(\/(?:[a-z0-9_-]+\/)*search\/?)(?:\\?"|')\s*:\s*(?:\\?"|')search(?:\\?"|')/i
const DECLARED_ROUTE_KEY_RE = /(?:\\?"|')(?:searchPath|searchRoute|searchUrl)(?:\\?"|')\s*:\s*(?:\\?"|')(\/(?:[a-z0-9_-]+\/)*search(?:\/|\?[a-z_]+=)?)(?:\\?"|')/i

/**
 * Discovers search routes explicitly declared in SSR framework manifests
 * (e.g. Next.js RSC `__next_f`, `__NEXT_DATA__`, Nuxt) when no classic `<form>`
 * is rendered on mobile/SPA entry pages. Pure text inspection; never evaluates JS.
 */
function declaredRouteSearch(document: Document, baseUrl: string): CatalogRequest | undefined {
  let scanned = 0
  for (const script of document.querySelectorAll('script:not([src])')) {
    if (scanned >= 24) break
    const type = (script.getAttribute('type') || '').toLowerCase()
    if (type && type !== 'text/javascript' && type !== 'application/javascript' && type !== 'application/json') continue
    const body = script.textContent || ''
    if (!body || body.length > 262144 || !/search/i.test(body)) continue
    scanned++
    const match = body.match(DECLARED_ROUTE_MAP_RE) ?? body.match(DECLARED_ROUTE_KEY_RE)
    const rawRoute = match?.[1]
    if (!rawRoute) continue
    const template = rawRoute.endsWith('/') || rawRoute.endsWith('=')
      ? `${rawRoute}{query}`
      : `${rawRoute}/{query}`
    const url = searchCapabilityUrl(template, baseUrl)
    if (url) return { url: url.replace(/%7Bquery%7D/gi, '{query}'), method: 'GET' }
  }
  return undefined
}

/** Shared deterministic discovery for static HTML and a rendered DOM snapshot. */
export function discoverPageCapabilities(document: Document, baseUrl: string, engine: FrameworkId, request: CatalogRequest, source: CatalogCapabilities['source'] = 'html'): CatalogCapabilities {
  const forms = discoverFormCapabilities(document, baseUrl, engine, request)
  const links = discoverLinkControls(document, baseUrl, request.url, engine)
  const schemaSearch = forms.search ? undefined : structuredSearch(document, baseUrl)
  const manifestSearch = forms.search || schemaSearch ? undefined : declaredRouteSearch(document, baseUrl)
  const search = forms.search ?? schemaSearch ?? manifestSearch
  const signatures = new Set<string>()
  const controls = [...forms.controls, ...links.controls].filter(control => {
    const signature = control.semantic + ':' + control.choices.map(choice => JSON.stringify(choice.request)).join('|')
    if (signatures.has(signature)) return false
    signatures.add(signature)
    return true
  }).slice(0, MAX_CONTROLS)
  return {
    version: 1, source, engine, controls, search,
    searchEvidence: forms.searchEvidence ?? (schemaSearch
      ? { confidence: 'direct', signals: ['schema-search-action', 'declared-url-template'] }
      : manifestSearch
        ? { confidence: 'corroborated', signals: ['ssr-route-manifest', 'declared-search-route'] }
        : undefined),
    nextRequest: forms.nextRequest,
    issues: [...forms.issues, ...links.issues].slice(0, 24),
  }
}
