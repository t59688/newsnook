import { Capacitor } from '@capacitor/core'

import { getRuntimeProxyPrefs, nativeFetchBytes } from '../../lib/http'
import { currentProxyRuntime } from './runtime'
import { resolveProxyTransport } from './transport'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

/** Keep the browser from connecting directly when an image requires the app's native tunnel. */
export function nativeArticleImageMatcher(): ((url: string) => boolean) | undefined {
  const prefs = getRuntimeProxyPrefs()
  const runtime = currentProxyRuntime()
  if (!runtime.native || !prefs?.proxyUrl || prefs.mode === 'off') return undefined
  return (url) => /^https?:/i.test(url) && resolveProxyTransport(url, undefined, prefs, runtime).kind === 'native-tunnel'
}

export async function resolvePlayableImageSrc(
  url: string,
  options?: {
    /** WebView 直连失败后，强制改用 Capacitor/OkHttp 字节请求，即使当前未配置隧道代理。 */
    forceNative?: boolean
    /** 部分图片 CDN（尤其 zhimg）会校验来源；失败补救时显式发送正文来源。 */
    referer?: string
    signal?: AbortSignal
    /** A staged article image must not retry a failed configured tunnel directly. */
    noDirectFallbackFromTunnel?: boolean
  },
): Promise<string> {
  if (!url.startsWith('http')) return url
  if (!Capacitor.isNativePlatform()) return url

  const prefs = getRuntimeProxyPrefs()
  const runtime = currentProxyRuntime()
  const transport = resolveProxyTransport(url, undefined, prefs, runtime)
  const tunnel = transport.kind === 'native-tunnel' ? transport.tunnel : undefined
  if (!options?.forceNative && !tunnel) return url
  if (transport.kind === 'unsupported') return url

  try {
    const host = new URL(url).hostname.toLowerCase()
    const referer = options?.referer ?? (host.endsWith('.zhimg.com') || host === 'zhimg.com' ? 'https://www.zhihu.com/' : undefined)
    const requestUrl = transport.kind === 'web-wrap' ? transport.requestUrl : url
    const result = await nativeFetchBytes(
      requestUrl,
      {
        'User-Agent': BROWSER_UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...(referer ? { Referer: referer } : {}),
      },
      tunnel,
      options?.signal,
    )
    if (result.status < 200 || result.status >= 300) throw new Error('Image request failed')
    const type = result.contentType || 'image/jpeg'
    if (result.contentType && !result.contentType.toLowerCase().startsWith('image/')) throw new Error('Invalid image response')
    const blob = new Blob([result.data], { type })
    return URL.createObjectURL(blob)
  } catch (error) {
    if (tunnel && options?.noDirectFallbackFromTunnel) throw error
    return url
  }
}

export function revokeBlobUrl(url: string | null | undefined): void {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
}
