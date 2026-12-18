import { useEffect, useMemo, useRef, useState } from 'react'
import { Headphones, Pause, Play, Settings2, SkipBack, SkipForward, Sparkles, Timer, Volume2, X } from 'lucide-react'
import { getReadAloudService } from '../readAloud/service'
import { DEFAULT_READ_ALOUD_PREFS } from '../readAloud/config'
import type { ReadAloudDocument, ReadAloudPrefs, ReadAloudSnapshot } from '../readAloud/types'
import { DEFAULT_AI_PREFS } from '../translation/aiConfig'
import type { AiPrefs } from '../translation/types'

const RATES = [0.85, 1, 1.2, 1.4, 1.7] as const
const TIMERS = [0, 15, 30, 60] as const

export function ebookReadAloudId(bookId: string, sectionIndex: number): string {
  return `ebook:${bookId}:${sectionIndex}`
}

export function isEbookReadAloudActive(snapshot: ReadAloudSnapshot, bookId: string): boolean {
  const active = snapshot.state === 'playing' || snapshot.state === 'paused' || snapshot.state === 'loading'
  return active && Boolean(snapshot.articleId?.startsWith(`ebook:${bookId}:`))
}

function buildBookSegments(rawText: string, chapterTitle: string) {
  const chunks = rawText
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const segments: ReadAloudDocument['segments'] = []
  let idx = 0
  if (chapterTitle && chapterTitle !== '正文') {
    segments.push({ id: `s-${idx}`, index: idx, kind: 'heading', text: chapterTitle })
    idx++
  }
  for (const para of chunks) {
    // Keep each spoken utterance under ~260 chars for crisp pause/resume & Android TTS limits
    let remaining = para
    while (remaining.length > 260) {
      const slice = remaining.slice(0, 260)
      const cut = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('！'), slice.lastIndexOf('？'), slice.lastIndexOf('. '), slice.lastIndexOf(';'))
      const splitAt = cut > 80 ? cut + 1 : 240
      const piece = remaining.slice(0, splitAt).trim()
      if (piece) {
        segments.push({ id: `s-${idx}`, index: idx, kind: 'paragraph', text: piece })
        idx++
      }
      remaining = remaining.slice(splitAt).trim()
    }
    if (remaining) {
      segments.push({ id: `s-${idx}`, index: idx, kind: 'paragraph', text: remaining })
      idx++
    }
  }
  return segments
}

function nearestRate(value: number): number {
  let best: number = RATES[1]
  let bestDiff = Math.abs(value - best)
  for (const candidate of RATES) {
    const diff = Math.abs(value - candidate)
    if (diff < bestDiff) {
      best = candidate
      bestDiff = diff
    }
  }
  return best
}

export function BookTtsBar({
  bookId,
  bookTitle,
  sectionIndex,
  chapterTitle,
  readAloudPrefs = DEFAULT_READ_ALOUD_PREFS,
  aiPrefs = DEFAULT_AI_PREFS,
  onReadAloudPrefsChange,
  onReadAloudSettings,
  loadChapterText,
  onNextChapter,
  onClose,
}: {
  bookId: string
  bookTitle: string
  sectionIndex: number
  chapterTitle: string
  readAloudPrefs?: ReadAloudPrefs
  aiPrefs?: AiPrefs
  onReadAloudPrefsChange?: (next: ReadAloudPrefs) => void
  onReadAloudSettings?: () => void
  loadChapterText: (index: number) => Promise<string>
  onNextChapter: () => boolean
  onClose: () => void
}) {
  const service = useMemo(() => getReadAloudService(), [])
  const [snapshot, setSnapshot] = useState<ReadAloudSnapshot>(() => service.getSnapshot())
  const [sleepMinutes, setSleepMinutes] = useState(0)
  const [remainingMin, setRemainingMin] = useState(0)
  const [emptyError, setEmptyError] = useState('')
  const sleepDeadline = useRef<number | null>(null)
  const autoAdvanced = useRef<number | null>(null)
  const prefsRef = useRef(readAloudPrefs)
  const aiRef = useRef(aiPrefs)
  prefsRef.current = readAloudPrefs
  aiRef.current = aiPrefs

  const articleId = ebookReadAloudId(bookId, sectionIndex)
  const isAiEngine = readAloudPrefs.engine === 'ai'

  useEffect(() => service.subscribe(setSnapshot), [service])

  // Sync global preferences (engine / rate / voice / AI config) to the active service
  useEffect(() => {
    void service.updatePreferences(readAloudPrefs, aiPrefs)
  }, [aiPrefs, readAloudPrefs, service])

  // Start reading current chapter only if it is not already active in the shared global service.
  // Never call service.stop() on unmount so returning from a book keeps background TTS playing.
  useEffect(() => {
    let active = true
    setEmptyError('')
    autoAdvanced.current = null
    const current = service.getSnapshot()
    const alreadyActive =
      current.articleId === articleId &&
      (current.state === 'playing' || current.state === 'paused' || current.state === 'loading')
    if (alreadyActive) return () => { active = false }

    void loadChapterText(sectionIndex)
      .then(async (raw) => {
        if (!active) return
        const segments = buildBookSegments(raw, chapterTitle)
        if (!segments.length) {
          setEmptyError('当前页没有可朗读的文字。')
          return
        }
        const doc: ReadAloudDocument = {
          articleId,
          title: `${bookTitle} · ${chapterTitle}`,
          sourceName: '本地听书',
          segments,
        }
        await service.start(doc, prefsRef.current, aiRef.current, { resumeSaved: true })
      })
      .catch(() => {
        if (active) setEmptyError('当前章节文字暂无法朗读。')
      })
    return () => { active = false }
  }, [articleId, bookTitle, chapterTitle, loadChapterText, sectionIndex, service])

  // Auto-advance to next chapter when current chapter finishes
  useEffect(() => {
    if (snapshot.articleId === articleId && snapshot.state === 'ended' && autoAdvanced.current !== sectionIndex) {
      autoAdvanced.current = sectionIndex
      onNextChapter()
    }
  }, [articleId, onNextChapter, sectionIndex, snapshot.articleId, snapshot.state])

  // Sleep timer countdown
  useEffect(() => {
    if (!sleepMinutes) {
      sleepDeadline.current = null
      setRemainingMin(0)
      return
    }
    sleepDeadline.current = Date.now() + sleepMinutes * 60_000
    setRemainingMin(sleepMinutes)
    const interval = setInterval(() => {
      if (!sleepDeadline.current) return
      const leftMs = sleepDeadline.current - Date.now()
      if (leftMs <= 0) {
        sleepDeadline.current = null
        setSleepMinutes(0)
        setRemainingMin(0)
        void service.pause()
      } else {
        setRemainingMin(Math.ceil(leftMs / 60_000))
      }
    }, 15_000)
    return () => clearInterval(interval)
  }, [sleepMinutes, service])

  const playing = snapshot.state === 'playing' || snapshot.state === 'loading'
  const currentRate = nearestRate(readAloudPrefs.rate)
  const hasError = Boolean(emptyError || snapshot.error)

  const toggleEngine = () => {
    const nextEngine: ReadAloudPrefs['engine'] = isAiEngine ? 'system' : 'ai'
    const nextPrefs: ReadAloudPrefs = { ...readAloudPrefs, engine: nextEngine }
    onReadAloudPrefsChange?.(nextPrefs)
    void service.updatePreferences(nextPrefs, aiPrefs)
  }

  const cycleRate = () => {
    const idx = RATES.indexOf(currentRate as (typeof RATES)[number])
    const next = RATES[(idx + 1) % RATES.length]
    const nextPrefs: ReadAloudPrefs = { ...readAloudPrefs, rate: next }
    onReadAloudPrefsChange?.(nextPrefs)
    void service.updatePreferences(nextPrefs, aiPrefs)
  }

  const cycleTimer = () => {
    const next = TIMERS[(TIMERS.indexOf(sleepMinutes as (typeof TIMERS)[number]) + 1) % TIMERS.length]
    setSleepMinutes(next)
  }

  const statusText =
    emptyError ||
    snapshot.error ||
    `${chapterTitle} · ${snapshot.segmentCount ? `${snapshot.segmentIndex + 1}/${snapshot.segmentCount}` : '准备朗读…'}`

  return (
    <div className="bk-tts-bar" role="region" aria-label="本地听书控制">
      <div className="bk-tts-info">
        <Headphones size={15} aria-hidden />
        <span className={hasError ? 'bk-tts-error' : undefined}>{statusText}</span>
        {onReadAloudSettings && (
          <button
            type="button"
            className="bk-tts-settings-link"
            onClick={onReadAloudSettings}
            aria-label="打开朗读设置"
          >
            {hasError ? '去配置' : <Settings2 size={14} />}
          </button>
        )}
      </div>
      <div className="bk-tts-controls">
        <button
          type="button"
          className="bk-tts-chip"
          aria-pressed={isAiEngine}
          onClick={toggleEngine}
          aria-label={isAiEngine ? '当前 AI 语音，点此切换系统语音' : '当前系统语音，点此切换 AI 语音'}
        >
          {isAiEngine ? <Sparkles size={13} /> : <Volume2 size={13} />}
          {isAiEngine ? 'AI' : '系统'}
        </button>
        <button type="button" className="bk-tts-chip" onClick={cycleRate} aria-label={`语速 ${currentRate} 倍`}>
          {currentRate}x
        </button>
        <button type="button" className="bk-tts-chip" aria-pressed={sleepMinutes > 0} onClick={cycleTimer} aria-label="定时关闭">
          <Timer size={13} />{remainingMin > 0 ? `${remainingMin}分` : '定时'}
        </button>
        <div className="bk-tts-transport">
          <button type="button" className="bk-icon" aria-label="上一段" onClick={() => void service.previous()}>
            <SkipBack size={17} />
          </button>
          <button
            type="button"
            className="bk-tts-play"
            aria-label={playing ? '暂停朗读' : '继续朗读'}
            onClick={() => void (playing ? service.pause() : service.resume())}
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" className="bk-icon" aria-label="下一段" onClick={() => void service.next()}>
            <SkipForward size={17} />
          </button>
        </div>
        <button
          type="button"
          className="bk-icon"
          aria-label="关闭听书"
          onClick={() => {
            void service.stop()
            onClose()
          }}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  )
}
