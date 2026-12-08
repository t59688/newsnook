import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, X } from 'lucide-react'

import { GithubMark } from '../../components/GithubMark'

import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { lockBodyScroll } from '../../lib/bodyScrollLock'
import { openContentLink } from '../browser/browserOpen'
import { canOpenLaunchUrl, openLaunchUrl } from './launch'
import {
  SUPPORT_COPY,
  SUPPORT_MORE,
  SUPPORT_PAY_QRS,
  type SupportChannel,
} from './channels'

/** 退场动画时长（ms），与面板 transition 的 duration-[220ms] 保持一致。 */
const EXIT_MS = 220

interface Props {
  open: boolean
  onClose: () => void
}

/**
 * 打赏底部卡片：付款码并排（长按保存 → 相册扫码），公众号与 GitHub
 * 归入「更多支持」。挂载/退场动画、返回键层与背景滚动锁在此管理；
 * 渠道细节全部来自 channels.ts，换码不动 UI。
 */
export function SupportSheet({ open, onClose }: Props) {
  const [mounted, setMounted] = useState(false)
  const [visible, setVisible] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    if (open) {
      setMounted(true)
      if (reduced) {
        setVisible(true)
        return
      }
      // 先让浏览器画出关闭帧，再切到开帧，CSS transition 才能接管。
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    }
    setVisible(false)
    const timer = setTimeout(() => setMounted(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [open, reduced])

  useHardwareBackLayer(open, () => {
    onClose()
    return true
  })

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    return lockBodyScroll()
  }, [open])

  useEffect(() => {
    if (!mounted) return
    if (open) {
      restoreFocusRef.current = (document.activeElement as HTMLElement | null) ?? null
      panelRef.current?.focus?.()
    } else {
      restoreFocusRef.current?.focus?.()
      restoreFocusRef.current = null
    }
  }, [open, mounted])

  if (!mounted) return null

  const panelTransition = reduced
    ? ''
    : 'transition-transform duration-[220ms] ease-[var(--ease-ink,cubic-bezier(0.22,1,0.36,1))]'
  const backdropTransition = reduced ? '' : 'transition-opacity duration-[220ms]'

  // 「更多支持」用发丝线列表而非边框卡：编辑性语言里盒子越少越安静，
  // 整张卡片只留「纸票」一种物件语言。
  const renderMore = (channel: SupportChannel) => {
    if (channel.kind === 'qr') {
      // 配了 launchUrl 且平台接得住（如 Android 上的公众号 wxp://）则整行可点按直达
      const launch =
        channel.launchUrl && canOpenLaunchUrl(channel.launchUrl) ? channel.launchUrl : undefined
      const inner = (
        <>
          <span className="shrink-0 rounded-lg bg-white p-1">
            <img
              src={channel.qrSrc}
              alt={`${channel.label}二维码`}
              width={56}
              height={56}
              className="h-14 w-14"
              draggable={false}
            />
          </span>
          <span className="min-w-0">
            <span className="block text-[13.5px] text-paper">{channel.label}</span>
            {channel.caption && (
              <span className="mt-0.5 block text-[11px] leading-relaxed text-paper-faint">
                {channel.caption}
              </span>
            )}
          </span>
        </>
      )
      return launch ? (
        <button
          key={channel.id}
          type="button"
          onClick={() => openLaunchUrl(launch)}
          className="flex w-full items-center gap-3.5 py-3 text-left transition-colors hover:bg-ink-raised/30 active:scale-[0.99]"
        >
          {inner}
        </button>
      ) : (
        <div key={channel.id} className="flex items-center gap-3.5 py-3">
          {inner}
        </div>
      )
    }
    return (
      <button
        key={channel.id}
        type="button"
        onClick={() => openContentLink(channel.href)}
        className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-ink-raised/30 active:bg-ink-raised/50"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink-raised/60 text-paper">
          <GithubMark size={17} />
        </span>
        <span className="min-w-0 flex-1 text-[13.5px] text-paper">{channel.label}</span>
        <ExternalLink size={14} strokeWidth={1.5} className="shrink-0 text-paper-faint" />
      </button>
    )
  }

  return createPortal(
    <div
      data-support-sheet
      data-no-page-tap
      className="fixed inset-0 z-[80] flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={SUPPORT_COPY.eyebrow}
    >
      <button
        type="button"
        aria-label="关闭打赏卡片"
        className={`min-h-0 flex-1 bg-ink/55 ${backdropTransition} ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`ink-grain relative shrink-0 border-t border-haze bg-ink focus:outline-none ${panelTransition} ${
          visible ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div
          className="max-h-[86dvh] overflow-y-auto pt-4"
          style={{ paddingBottom: 'calc(var(--sab) + 16px)' }}
        >
          <div className="page-x mx-auto w-full max-w-md">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-cinnabar-soft">
                  <span className="h-px w-5 bg-cinnabar" aria-hidden />
                  {SUPPORT_COPY.eyebrow}
                </p>
                <h2 className="mt-2 font-display text-[19px] leading-snug text-paper">
                  {SUPPORT_COPY.lede}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-paper-muted transition-colors hover:bg-ink-raised hover:text-paper"
              >
                <X size={16} strokeWidth={1.7} />
              </button>
            </div>

            {/* 付款码做「纸票」物件：白底票面 + 朱砂套准角标 + 发丝线分隔署名，
                让码面有印刷品的仪式感，而不是灰卡里贴一块白贴纸 */}
            <div className="mt-5 grid grid-cols-2 gap-3">
              {SUPPORT_PAY_QRS.map((channel) => {
                // 平台不接的 scheme（如 Web 上的 wxp://）保持扫码态，避免点了无反应
                const launch =
                  channel.launchUrl && canOpenLaunchUrl(channel.launchUrl)
                    ? channel.launchUrl
                    : undefined
                const ticket = (
                  <>
                    <span aria-hidden className="pointer-events-none absolute inset-0">
                      <span className="absolute left-1.5 top-1.5 h-2.5 w-2.5 border-l border-t border-cinnabar/70" />
                      <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 border-r border-t border-cinnabar/70" />
                      <span className="absolute bottom-1.5 left-1.5 h-2.5 w-2.5 border-b border-l border-cinnabar/70" />
                      <span className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 border-b border-r border-cinnabar/70" />
                    </span>
                    <img
                      src={channel.qrSrc}
                      alt={`${channel.label}收款码`}
                      width={128}
                      height={128}
                      className="mx-auto h-32 w-32"
                      draggable={false}
                    />
                    <span className="mt-3 block h-px bg-black/10" aria-hidden />
                    <span className="mt-2 block text-center text-[12.5px] font-medium text-black/85">
                      {channel.label}
                    </span>
                  </>
                )
                const baseClass = 'relative rounded-xl bg-white p-3.5 pb-3 shadow-[var(--shadow-lift)]'
                // 配了 launchUrl 的纸票可点按直达对应支付应用；长按保存扫码仍可用
                return launch ? (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => openLaunchUrl(launch)}
                    className={`${baseClass} transition-transform duration-100 active:scale-[0.97]`}
                  >
                    {ticket}
                  </button>
                ) : (
                  <div key={channel.id} className={baseClass}>
                    {ticket}
                  </div>
                )
              })}
            </div>
            <p className="mt-2.5 text-center font-mono text-[10px] leading-relaxed text-paper-faint">
              {SUPPORT_PAY_QRS.some((channel) => channel.launchUrl)
                ? SUPPORT_COPY.qrHintLaunch
                : SUPPORT_COPY.qrHint}
            </p>

            <p className="mt-6 flex items-center gap-2 font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
              <span className="h-px w-4 bg-haze" aria-hidden />
              {SUPPORT_COPY.moreHeading}
            </p>
            <div className="mt-2.5 divide-y divide-haze border-y border-haze">
              {SUPPORT_MORE.map(renderMore)}
            </div>

            <p className="mt-5 pb-1 text-center font-mono text-[10px] text-paper-faint">
              {SUPPORT_COPY.footer}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}