import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

type NativeLaunchBridge = { openUri?: (uri: string) => void }

/** 与历史可用路径一致：直接读 window.NewsNookNative（勿绕 globalThis.window 包装）。 */
function getNativeLaunchBridge(): NativeLaunchBridge | undefined {
  if (typeof window !== 'undefined') {
    return (window as any).NewsNookNative as NativeLaunchBridge | undefined
  }
  return undefined
}

/**
 * 直达支付应用 / 公众号：
 * - http(s)（支付宝 App Link）：Android 走系统浏览器 Custom Tabs，由系统接住并唤起应用；
 * - 自定义 scheme（微信 wxp://）：Custom Tabs 只收 http(s)，改发原生 ACTION_VIEW intent，
 *   交系统解析接收者；解析不到留在原地，卡片里的二维码兜底始终在；
 * - Web：新窗口打开（网页版同样给出可被手机扫的码）。
 */
export function openLaunchUrl(url: string): void {
  if (Capacitor.getPlatform() === 'android') {
    if (!/^https?:/i.test(url)) {
      const bridge = getNativeLaunchBridge()
      if (bridge?.openUri) {
        bridge.openUri(url)
        return
      }
    }
    void Browser.open({ url })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * 当前平台能否直达：Web 只认 http(s)（微信码编码为 wxp:// 自定义 scheme，
 * 桌面没有接收者，点了无反应不如保持扫码）；Android 一切 scheme 都交给系统。
 */
export function canOpenLaunchUrl(url: string): boolean {
  return Capacitor.getPlatform() === 'android' || /^https?:/i.test(url)
}