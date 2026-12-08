import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

/**
 * 直达支付应用：Android 走系统浏览器（Custom Tabs），让系统去接码内编码的
 * App Link（qr.alipay.com / qr.weixin.qq.com）并唤起支付宝 / 微信——应用内
 * 浏览器工作区不解析 App Link，故不用它。Web 端新窗口打开：两家网页版同样
 * 给出可被手机扫的码。
 */
export function openLaunchUrl(url: string): void {
  if (Capacitor.getPlatform() === 'android') {
    void Browser.open({ url })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}