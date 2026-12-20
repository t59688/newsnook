/** Local reading time & streak statistics (local-first, stored in localStorage). */

const STATS_KEY = 'newsnook:ebook:reading-stats:v1'
const MAX_DAYS = 180

export type ReadingStatsStore = {
  days: Record<string, number>
  books: Record<string, number>
}

export type ReadingDayPoint = {
  key: string
  label: string
  seconds: number
  isToday: boolean
}

export type ReadingStatsSummary = {
  todaySeconds: number
  totalSeconds: number
  streakDays: number
  week: ReadingDayPoint[]
  maxWeekSeconds: number
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

export function dayKeyFor(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function loadReadingStats(): ReadingStatsStore {
  try {
    const raw = JSON.parse(localStorage.getItem(STATS_KEY) || '{}') as Partial<ReadingStatsStore>
    const days: Record<string, number> = {}
    const books: Record<string, number> = {}
    if (raw.days && typeof raw.days === 'object') {
      for (const [k, v] of Object.entries(raw.days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
          days[k] = Math.round(v)
        }
      }
    }
    if (raw.books && typeof raw.books === 'object') {
      for (const [k, v] of Object.entries(raw.books)) {
        if (k && typeof v === 'number' && Number.isFinite(v) && v > 0) {
          books[k] = Math.round(v)
        }
      }
    }
    return { days, books }
  } catch {
    return { days: {}, books: {} }
  }
}

export function recordReadingSeconds(bookId: string, seconds: number, now = new Date()): void {
  const delta = Math.round(seconds)
  if (!bookId || delta <= 0 || delta > 600) return
  const store = loadReadingStats()
  const today = dayKeyFor(now)
  store.days[today] = (store.days[today] ?? 0) + delta
  store.books[bookId] = (store.books[bookId] ?? 0) + delta

  const keys = Object.keys(store.days).sort()
  if (keys.length > MAX_DAYS) {
    for (const stale of keys.slice(0, keys.length - MAX_DAYS)) {
      delete store.days[stale]
    }
  }
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(store))
  } catch {
    /* ignore storage quota failures for optional stats */
  }
}

export function summarizeReadingStats(store: ReadingStatsStore, now = new Date()): ReadingStatsSummary {
  const today = dayKeyFor(now)
  const todaySeconds = store.days[today] ?? 0
  let totalSeconds = 0
  for (const seconds of Object.values(store.days)) totalSeconds += seconds

  // Consecutive days streak (counts today if read today, otherwise checks from yesterday)
  let streakDays = 0
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if ((store.days[dayKeyFor(cursor)] ?? 0) <= 0) {
    cursor.setDate(cursor.getDate() - 1)
  }
  while ((store.days[dayKeyFor(cursor)] ?? 0) > 0) {
    streakDays++
    cursor.setDate(cursor.getDate() - 1)
  }

  const week: ReadingDayPoint[] = []
  let maxWeekSeconds = 60
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    const key = dayKeyFor(d)
    const seconds = store.days[key] ?? 0
    if (seconds > maxWeekSeconds) maxWeekSeconds = seconds
    week.push({
      key,
      label: offset === 0 ? '今' : WEEKDAYS[d.getDay()],
      seconds,
      isToday: offset === 0,
    })
  }

  return { todaySeconds, totalSeconds, streakDays, week, maxWeekSeconds }
}

export function formatReadingDuration(seconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, seconds) / 60)
  if (totalMinutes < 1) return seconds > 0 ? '<1 分钟' : '0 分钟'
  if (totalMinutes < 60) return `${totalMinutes} 分钟`
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`
}
