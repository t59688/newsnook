import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, X } from 'lucide-react'

import { GithubMark } from '../../components/GithubMark'

import { useHardwareBackLayer } from '../../hooks/useHardwareBackLayer'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { lockBodyScroll } from '../../lib/bodyScrollLock'
import { openContentLink } from '../browser/browserOpen'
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

  const renderMore = (channel: SupportChannel) => {
    if (channel.kind === 'qr') {
      return (
        <div
          key={channel.id}
          className="flex items-center gap-3.5 rounded-2xl border border-haze bg-ink-raised p-3"
        >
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
        </div>
      )
    }
    return (
      <button
        key={channel.id}
        type="button"
        onClick={() => openContentLink(channel.href)}
        className="flex w-full items-center gap-3 rounded-2xl border border-haze bg-ink-raised px-3.5 py-3 text-left transition-colors hover:border-cinnabar/40 active:scale-[0.99]"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink/60 text-paper">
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
      className="fixed inset-0 z-[70] flex flex-col justify-end"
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
        className={`shrink-0 border-t border-haze bg-ink focus:outline-none ${panelTransition} ${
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

            <div className="mt-5 grid grid-cols-2 gap-3">
              {SUPPORT_PAY_QRS.map((channel) => (
                <div
                  key={channel.id}
                  className="flex flex-col items-center gap-2 rounded-2xl border border-haze bg-ink-raised p-3"
                >
                  <span className="rounded-lg bg-white p-1.5">
                    <img
                      src={channel.qrSrc}
                      alt={`${channel.label}收款码`}
                      width={104}
                      height={104}
                      className="h-[104px] w-[104px]"
                      draggable={false}
                    />
                  </span>
                  <span className="text-[12.5px] text-paper">{channel.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-2.5 text-center font-mono text-[10px] leading-relaxed text-paper-faint">
              {SUPPORT_COPY.qrHint}
            </p>

            <p className="mt-6 flex items-center gap-2 font-mono text-[9.5px] tracking-[0.2em] text-paper-faint">
              <span className="h-px w-4 bg-haze" aria-hidden />
              {SUPPORT_COPY.moreHeading}
            </p>
            <div className="mt-2.5 space-y-2.5">{SUPPORT_MORE.map(renderMore)}</div>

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