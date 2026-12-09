/**
 * 打赏渠道配置：UI 不硬编码任何渠道细节，换码只改这里或 public/tip/ 下的图。
 *
 * 占位码由 scripts/tip-placeholder-qr.mjs 生成（结构仿 QR、不可扫）；
 * 导出真实收款码后替换 public/tip/ 同名文件，或把 qrSrc 指向外部地址。
 * 表面零实名：所有 label / caption 只出现品牌名或账号名，不出现个人实名。
 */

export type SupportQrChannel = {
  kind: 'qr'
  id: string
  label: string
  caption?: string
  qrSrc: string
  /**
   * 码内编码的地址（用任一扫码工具扫一次本码、复制链接即得）。
   * 配置后点按码面可直达对应应用；缺省则只支持扫码。
   * 成色差异：支付宝（qr.alipay.com）App Link 被系统直接接住；
   * 微信（qr.weixin.qq.com）经浏览器中转页，多一次「打开微信」。
   */
  launchUrl?: string
}

export type SupportLinkChannel = {
  kind: 'link'
  id: string
  label: string
  href: string
}

export type SupportChannel = SupportQrChannel | SupportLinkChannel

/** 付款码：两枚并排，扫哪张都行，少一层选择；launchUrl 由 scripts/decode-tip-qrs.mjs 解码填入 */
export const SUPPORT_PAY_QRS: SupportQrChannel[] = [
  {
    kind: 'qr',
    id: 'alipay',
    label: '支付宝',
    qrSrc: '/tip/alipay.jpg',
    launchUrl: 'https://qr.alipay.com/fkx10945m1fwt266xfxns18',
  },
  {
    kind: 'qr',
    id: 'wechat',
    label: '微信',
    qrSrc: '/tip/wxpay.png',
    // wxp:// 自定义 scheme：仅 Android 交给系统 intent；Web 端无接收者，保持扫码
    launchUrl: 'wxp://f2f0TdfIGUGTSydDOVvxmfhPEQnRyWPrAzehKrJJwoVz0tKsRwkOh03mu2WPb65bIwHi',
  },
]

/** 更多支持方式：关注公众号与开源赞助 */
export const SUPPORT_MORE: SupportChannel[] = [
  {
    kind: 'qr',
    id: 'official',
    label: '微信公众号',
    caption: '扫码关注，接收更新与开发杂谈',
    qrSrc: '/tip/gzh.png',
    // weixin.qq.com/r/ 短链：浏览器中转页再唤起微信到公众号主页
    launchUrl: 'http://weixin.qq.com/r/mp/8zqdhVnEcAQPrR3m92-h',
  },
  {
    kind: 'link',
    id: 'github',
    label: 'GitHub · 开源与赞助',
    href: 'https://github.com/t59688/newsnook',
  },
]

export const SUPPORT_COPY = {
  eyebrow: '打赏',
  lede: '若这款工具帮到你，请我喝杯茶。',
  qrHint: '长按保存 → 打开支付宝 / 微信，扫一扫相册中的二维码',
  qrHintLaunch: '点按码面直达支付宝 / 微信；长按保存后扫相册二维码',
  moreHeading: '更多支持',
  footer: '打赏自愿；工具照旧——无广告、无会员。',
} as const