import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { Download, Share2, Sparkles } from 'lucide-react'
import { BookPanel } from './BookPanel'

export type QuoteCardPayload = {
  quote: string
  note?: string
  bookTitle: string
  author?: string
}

type CardPalette = {
  id: string
  label: string
  bg: string
  card: string
  fg: string
  muted: string
  accent: string
  rule: string
}

const cardPalettes: readonly CardPalette[] = [
  { id: 'paper', label: '素纸', bg: '#efe9dc', card: '#fbf8f1', fg: '#231e18', muted: '#756c60', accent: '#9b3e2e', rule: '#e3dac8' },
  { id: 'parchment', label: '羊皮', bg: '#e5d7bb', card: '#f3e8d2', fg: '#2d2217', muted: '#786651', accent: '#8c4e24', rule: '#d8c5a3' },
  { id: 'sage', label: '护眼', bg: '#d4e2d2', card: '#eaf2e8', fg: '#1d2b22', muted: '#5a6e60', accent: '#2f6d51', rule: '#c5d6c3' },
  { id: 'mist', label: '晴岚', bg: '#d8e3ec', card: '#edf3f8', fg: '#1d2630', muted: '#5c6b7a', accent: '#2d5a87', rule: '#cad7e2' },
  { id: 'slate', label: '暮岩', bg: '#181a1e', card: '#23262c', fg: '#e2ded6', muted: '#99958d', accent: '#d8a06a', rule: '#343841' },
  { id: 'oled', label: '墨夜', bg: '#050608', card: '#111317', fg: '#d6d0c5', muted: '#8a857c', accent: '#cf8597', rule: '#252830' },
]

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!para.trim()) { lines.push(''); continue }
    let line = ''
    for (const ch of Array.from(para)) {
      const next = line + ch
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line)
        line = ch
      } else {
        line = next
      }
    }
    if (line) lines.push(line)
  }
  return lines.slice(0, 22)
}

function drawQuoteCard(canvas: HTMLCanvasElement, payload: QuoteCardPayload, palette: CardPalette) {
  const width = 1080
  const padOuter = 68
  const padInner = 76
  const innerWidth = width - padOuter * 2
  const textWidth = innerWidth - padInner * 2

  const measureCtx = canvas.getContext('2d')
  if (!measureCtx) return

  const serif = '"Noto Serif SC", "Songti SC", Georgia, serif'
  const sans = '"Noto Sans SC", system-ui, sans-serif'

  measureCtx.font = `600 44px ${serif}`
  const quoteLines = wrapCanvasText(measureCtx, payload.quote.trim(), textWidth)

  measureCtx.font = `400 30px ${sans}`
  const noteLines = payload.note?.trim() ? wrapCanvasText(measureCtx, payload.note.trim(), textWidth - 28).slice(0, 6) : []

  const quoteHeight = quoteLines.length * 72
  const noteHeight = noteLines.length ? 48 + noteLines.length * 48 : 0
  const cardHeight = 170 + quoteHeight + noteHeight + 190
  const totalHeight = Math.max(880, cardHeight + padOuter * 2)

  canvas.width = width
  canvas.height = totalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // Outer canvas background
  ctx.fillStyle = palette.bg
  ctx.fillRect(0, 0, width, totalHeight)

  // Inner editorial paper sheet with subtle shadow
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.14)'
  ctx.shadowBlur = 44
  ctx.shadowOffsetY = 18
  ctx.fillStyle = palette.card
  const r = 34
  const x = padOuter
  const y = padOuter
  const h = totalHeight - padOuter * 2
  ctx.beginPath()
  ctx.roundRect(x, y, innerWidth, h, r)
  ctx.fill()
  ctx.restore()

  // Crisp inner hairline border
  ctx.strokeStyle = palette.rule
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(x, y, innerWidth, h, r)
  ctx.stroke()

  // Top accent bar & opening quote mark
  ctx.fillStyle = palette.accent
  ctx.fillRect(x + padInner, y + 66, 48, 5)

  ctx.font = `700 96px Georgia, serif`
  ctx.fillStyle = palette.accent
  ctx.globalAlpha = 0.28
  ctx.fillText('“', x + padInner - 8, y + 158)
  ctx.globalAlpha = 1

  // Quote body
  let cursorY = y + 178
  ctx.font = `600 44px ${serif}`
  ctx.fillStyle = palette.fg
  for (const line of quoteLines) {
    if (line) ctx.fillText(line, x + padInner, cursorY)
    cursorY += 72
  }

  // Optional personal note
  if (noteLines.length) {
    cursorY += 18
    const noteTop = cursorY - 26
    ctx.fillStyle = palette.accent
    ctx.globalAlpha = 0.65
    ctx.fillRect(x + padInner, noteTop, 4, noteLines.length * 48 + 8)
    ctx.globalAlpha = 1
    ctx.font = `400 30px ${sans}`
    ctx.fillStyle = palette.muted
    for (const line of noteLines) {
      if (line) ctx.fillText(line, x + padInner + 26, cursorY + 8)
      cursorY += 48
    }
  }

  // Footer divider & book colophon
  const footerY = y + h - 118
  ctx.strokeStyle = palette.rule
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x + padInner, footerY - 36)
  ctx.lineTo(x + innerWidth - padInner, footerY - 36)
  ctx.stroke()

  ctx.font = `700 32px ${serif}`
  ctx.fillStyle = palette.fg
  const titleLine = `《${payload.bookTitle}》`
  ctx.fillText(titleLine.length > 22 ? titleLine.slice(0, 21) + '…》' : titleLine, x + padInner, footerY + 14)

  ctx.font = `500 24px ${sans}`
  ctx.fillStyle = palette.muted
  const dateText = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date())
  const sub = [payload.author, dateText].filter(Boolean).join(' · ')
  ctx.fillText(sub, x + padInner, footerY + 54)
}

export function QuoteCardSheet({
  payload,
  initialSurface,
  onClose,
}: {
  payload: QuoteCardPayload
  initialSurface?: string
  onClose: () => void
}) {
  const [paletteId, setPaletteId] = useState(
    cardPalettes.some((p) => p.id === initialSurface) ? initialSurface! : 'paper',
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const palette = cardPalettes.find((p) => p.id === paletteId) ?? cardPalettes[0]

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    drawQuoteCard(canvas, payload, palette)
  }, [payload, palette])

  const exportCard = async (share: boolean) => {
    const canvas = canvasRef.current
    if (!canvas || busy) return
    setBusy(true)
    setMessage('')
    try {
      const filename = `${payload.bookTitle.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}-书摘卡.png`
      if (Capacitor.isNativePlatform()) {
        const dataUrl = canvas.toDataURL('image/png')
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
        const saved = await Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: Directory.Cache,
        })
        await Share.share({ title: payload.bookTitle, files: [saved.uri] })
        setMessage('已调起系统分享。')
      } else {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!blob) throw new Error('无法生成图片。')
        const file = new File([blob], filename, { type: 'image/png' })
        if (share && navigator.share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: payload.bookTitle, files: [file] })
          setMessage('已分享书摘卡片。')
        } else {
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = filename
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 1500)
          setMessage('已保存高清书摘图片。')
        }
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '操作未完成。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BookPanel
      title="精装书摘卡"
      className="bk-reader-tools-panel"
      leading={<Sparkles size={19} />}
      detail={payload.bookTitle}
      onClose={onClose}
    >
      <div className="bk-quote-card-studio">
        <div className="bk-quote-preview">
          <canvas ref={canvasRef} aria-label="书摘卡片预览" />
        </div>
        <div className="bk-quote-palettes" role="group" aria-label="卡片纸张风格">
          {cardPalettes.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === palette.id}
              onClick={() => setPaletteId(item.id)}
            >
              <span style={{ background: item.card, borderColor: item.rule }} aria-hidden />
              <small>{item.label}</small>
            </button>
          ))}
        </div>
        {message && <p className="bk-muted" role="status">{message}</p>}
        <div className="bk-form-actions">
          <button type="button" className="bk-tool-primary" disabled={busy} onClick={() => void exportCard(true)}>
            <Share2 size={16} />分享卡片
          </button>
          <button type="button" className="bk-btn" disabled={busy} onClick={() => void exportCard(false)}>
            <Download size={16} />保存图片
          </button>
        </div>
      </div>
    </BookPanel>
  )
}
