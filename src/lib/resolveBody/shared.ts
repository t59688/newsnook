/**
 * resolveBody 子模块共享工具与类型：正文清洗、HTML 转义、
 * 图片绝对化 + 代理 + 消毒的统一准备流程。
 * 对外公开 API 一律走 lib/resolveBody.ts 入口。
 */

import { Capacitor } from '@capacitor/core'

import { currentProxyRuntime } from '../../features/proxy/runtime'
import { resolveProxyTransport } from '../../features/proxy/transport'
import { getRuntimeProxyPrefs } from '../http'
import { normalizeContentImages } from '../normalizeImages'
import { sanitizeArticleHtml } from '../sanitize'
import type { PublisherPreviewSource } from '../feedBodyEvidence'
import type { WebCatalogDetailMeta } from '../../features/catalogEngine/detailMeta'
import type { CatalogEpisodeGroup } from '../../features/catalogEngine/episodes'
import type { CatalogItem } from '../../features/catalogEngine/types'

export type { PublisherPreviewSource } from '../feedBodyEvidence'

export type BodySource = 'feed' | 'feed-excerpt' | PublisherPreviewSource | 'readability' | 'netease' | 'video' | 'blocked'

export interface CatalogDetailPayload {
  meta: WebCatalogDetailMeta
  episodes: CatalogEpisodeGroup[]
  related: CatalogItem[]
  pageUrl: string
}

export interface ResolvedBody {
  contentHtml: string
  title?: string
  image?: string
  bodySource: BodySource
  /** Google News 等解码后的出版社 URL；外开浏览器优先用 */
  resolvedOriginUrl?: string
  /** CMS 影视/目录详情结构化数据（用于交互式选集、剧集信息与推荐面板） */
  catalogDetail?: CatalogDetailPayload
}

/**
 * 媒体地址探测完成后的增量更新。
 * 正文抽取不应等待播放器嗅探；阅读器可以先展示正文，再接收这次更新。
 */
export type MediaResolvedHandler = (resolved: ResolvedBody) => void

export { stripTags, escapeHtml } from '../htmlText'

function imageUrlTransform(url: string): string | null {
  const transport = resolveProxyTransport(
    url,
    undefined,
    getRuntimeProxyPrefs(),
    currentProxyRuntime(),
  )
  if (transport.kind === 'web-wrap') return transport.requestUrl
  return null
}

async function prepareHtml(html: string, baseUrl: string): Promise<string> {
  const normalized = normalizeContentImages(html, baseUrl, {
    // 浏览器开发态走图片代理；原生 App 直连（隧道图稍后 hydrate 成 blob）
    proxyImages: !Capacitor.isNativePlatform(),
    transformUrl: imageUrlTransform,
  })
  // Extraction and offline storage only carry sanitized text and media URLs.
  // Actual article images are requested exclusively by the presentation layer.
  return sanitizeArticleHtml(normalized)
}

export async function absolutizeHtml(html: string, baseUrl: string): Promise<string> {
  return prepareHtml(html, baseUrl)
}

export function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function httpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.href
      : undefined
  } catch {
    return undefined
  }
}
