# 打赏卡片（SupportSheet）设计

日期：2026-12-08 · 状态：已确认（hylf）· 分支：beta

## 背景与动机

Beta 用户反馈愿意付费但找不到打赏入口（应用内此前无任何打赏通道）。hylf 确认渠道为：支付宝、微信、公众号关注、GitHub；且**表面零实名**——应用内所有文案与标签只出现品牌名 / 账号名。

## 目标

- 关于页新增「支持 → 打赏」入口，打开底部打赏卡片。
- 付款码（支付宝 / 微信）并排展示；公众号与 GitHub 归入「更多支持」。
- 零云依赖：码图为包内静态资源，离线可用；GitHub 链接经 `openContentLink` 打开。
- 换码零成本：渠道细节全部在 `src/features/support/channels.ts`；占位码由
  `scripts/tip-placeholder-qr.mjs` 生成（结构仿 QR、不可扫），替换 `public/tip/` 同名文件即完成真码上线。

## 非目标 / 反目标

- 不做应用内记账 / 到账通知 / 会员体系；打赏发生在应用外。
- 不做 Play Billing（付费买断属未来议题）。
- 抽屉（侧边栏模式）不加打赏入口——打赏是低频支持动作，关于页是其语义位。
- 表面不出现个人实名；微信 / 支付宝码图自带的平台打码名属二维码固有属性，接受。

## 交互设计

- 入口：关于 → 支持 → 打赏（行样式与既有设置行同构：图标盒 + 标题 + 等宽副标题）。
- 卡片为底部 sheet（复用 ShareArticleSheet 的视觉语言：border-t 面板、`--sab` 安全区、
  页眉等宽 eyebrow + 关闭按钮），滑入 / 淡入 220ms，`useReducedMotion` 时直接显隐。
- 付款码置于白色圆角盒内（同时提供二维码静区）；「长按保存 → 相册扫码」一行说明
  解决手机对手机扫码问题。
- 关闭路径：关闭按钮、点背景、Esc、Android 返回键（`useHardwareBackLayer` LIFO）。
- 打开期间 `lockBodyScroll`；焦点进入面板、关闭还原。
- 文案（应用语气，零营销腔）：
  - 眉题「打赏」；主句「若这款工具帮到你，请我喝杯茶。」
  - 更多支持段眉题「更多支持」；公众号 caption「扫码关注，接收更新与开发杂谈」。
  - 页脚「打赏自愿；工具照旧——无广告、无会员。」（重申产品定位）。

## 实现要点

- `src/features/support/channels.ts`：`SUPPORT_PAY_QRS` / `SUPPORT_MORE` / `SUPPORT_COPY`。
- `src/features/support/SupportSheet.tsx`：挂载 / 退场状态机、返回键层、滚动锁、焦点管理；
  portal 至 body，`z-[70]`，`data-no-page-tap`。
- `src/components/GithubMark.tsx`：lucide 当前版本不导出 GitHub 图标，自 AboutScreen
  提取为共享线性图标组件（stroke 1.75 / currentColor）。
- App 持有 `supportOpen` 状态并渲染 sheet；AboutScreen 经 `onOpenSupport` 触发。

## 测试

- `scripts/support-sheet.test.tsx`（`npm run test:support-sheet`）：渠道与文案渲染、
  三枚码入包且被引用（`public/tip/*.svg` 存在性经 readFileSync 钉住）、关闭按钮、返回键层消费。

## 文档

- `docs/user-guide.md` 关于页小节补打赏说明；`AGENTS.md` 入口表增行。

## 增补：直达支付应用（launchUrl）

- `SupportQrChannel` 增加可选 `launchUrl`：码内编码的地址（用任一扫码工具扫一次本码、
  复制链接即得）。配置后点按码面直达对应支付应用；缺省只支持扫码（占位码期即此态）。
- 跳转走 `features/support/launch.ts`：Android 用系统浏览器（Custom Tabs，
  `@capacitor/browser`，与登录同约定）让系统去接码内 App Link——应用内浏览器工作区
  不解析 App Link；Web 新窗口打开（两家网页版同样给出可扫的码）。
- 成色差异（平台限制，非实现选择）：支付宝 `qr.alipay.com` 被系统 App Link 直接接住；
  微信 `qr.weixin.qq.com` 经浏览器中转页，多一次「打开微信」。
- 提示文案随配置切换（`qrHint` / `qrHintLaunch`）；长按保存扫码始终可用。
- **快捷入口**：抽屉与桌面侧栏底部工具条插入朱砂「打赏」chip（`onOpenSupport`，未传不渲染）。
  点按语义与抽屉其他动作一致：先关抽屉再开卡片；卡片 z-[80] 高于抽屉 z-[70]，
  避免与抽屉退场动画叠闪。
## 增补：公众号直达的最佳实践（2026-12-08）

结论（基于既有领域知识；本环境 WebSearch / DDG / Bing 均不可用，如实标注）：

- 微信**没有**一等公民的公开深链能从外部 App 直达任意公众号主页；社区共识是三层：
  1. **扫码**（唯一保证路径，所有应用的标准做法）；
  2. **scheme / intent 交手**（最佳努力，取决于接收应用是否注册该 scheme）；
  3. **复制名称到微信内搜索**（兜底，暂未做）。
- Android 上自定义 scheme（`wxp://`）的正确机制是 `ACTION_VIEW` intent——Custom Tabs
  只收 http(s)。故 `MainActivity.NativeThemeBridge` 新增 `openUri`
  （resolveActivity + NEW_TASK，解析不到静默 no-op），`launch.ts` 按 scheme 分流：
  http(s) → Custom Tabs（支付宝 App Link）；自定义 scheme → 原生 intent。
- Web 端无 `wxp://` 接收者 → 公众号行保持扫码态（`canOpenLaunchUrl`）。
- 二维码 + 长按保存是全平台保证兜底；直达只是加速器。
- 待真机验证：微信接外部 `wxp://` intent 是否落公众号首页；若不落，次选改走公众号
  `mp.weixin.qq.com` 主页链接（含 `__biz`，公众号后台或文章分享可取）经 Custom Tabs 交手。

## 素材映射更正（2026-12-08，hylf）

`wxpay.png` 实为**公众号码**（非微信收款码）。
  最终映射：支付宝 → `alipay.jpg`；公众号 → `wxpay.png`（`launchUrl` = 其解码 `wxp://`，
  「更多支持」行配 launchUrl 后整行可点按直达）；微信收款码待导出，暂以占位码
  `wechat.svg` 顶替且只支持扫码。
- 素材已到位（2026-12-08）：真实码图 `public/tip/alipay.jpg` / `wxpay.png` 入包；
  `scripts/decode-tip-qrs.mjs`（dev-only：jsqr / pngjs / jpeg-js）解码得
  支付宝 `https://qr.alipay.com/fkx…` 与微信 `wxp://f2f0…`，填入 `channels.ts`。
- **微信码编码为 `wxp://` 自定义 scheme**（非 http）：`canOpenLaunchUrl` 按平台判别——
  Android 一切 scheme 交系统 intent；Web 无接收者，微信码保持扫码态（避免点了无反应）。

### 再更正（2026-12-08，解码裁决）

上一节「wxpay.png 实为公众号码」系文件名误记。`scripts/decode-tip-qrs.mjs` 解码裁决：
`wxpay.png` → `wxp://f2f0…`（微信支付）、`gzh.png` → `http://weixin.qq.com/r/mp/…`（公众号主页短链）。
最终映射：支付宝 → `alipay.jpg`；**微信付款 → `wxpay.png`**（launchUrl = `wxp://`）；
**公众号 → `gzh.png`**（launchUrl = weixin 短链，经浏览器中转唤起微信）；
占位码 `wechat.svg` 退役删除。「待真机验证」一句随之修正：`wxp://` intent 应落微信付款页，
公众号直达走 weixin 短链中转。
  微信 Android 直达经 Custom Tabs 接住 wxp:// 的成色待真机验证；扫码兜底始终在。