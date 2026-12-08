import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

/**
 * 直达支付应用：Android 走系统浏览器（Custom Tabs），让系统去接码内编码的
 * App Link（qr.alipay.com）并唤起支付宝——应用内浏览器工作区不解析 App Link，
 * 故不用它。Web 端新窗口打开：网页版同样给出可被手机扫的码。
 */
export function openLaunchUrl(url: string): void {
  if (Capacitor.getPlatform() === 'android') {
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