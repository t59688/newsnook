import { catalogBaseUrl, catalogDocument } from '../catalogEngine/extractors/domCards'
export { siteUrl, searchCapabilityUrl, isSensitiveCatalogField } from './siteUrl'

export const MAX_CATALOG_BYTES = 2 * 1024 * 1024
export function pageContext(html: string, pageUrl: string) {
  if (new TextEncoder().encode(html).byteLength > MAX_CATALOG_BYTES) throw new Error('站点响应过大，暂时无法解析')
  const document = catalogDocument(html)
  return { html, pageUrl, document, baseUrl: catalogBaseUrl(document, pageUrl) }
}
export function isDisabled(node: Element): boolean {
  return node.hasAttribute('disabled') || node.getAttribute('aria-disabled') === 'true' || /(?:^|\s)(?:disabled|disable)(?:\s|$)/i.test(node.className || '') || Boolean(node.closest('[aria-disabled="true"], .disabled'))
}
