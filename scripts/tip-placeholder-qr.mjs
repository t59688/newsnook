/**
 * 生成打赏渠道的占位二维码图（public/tip/*.svg）。
 *
 * 占位码不可扫：结构仿 QR（三个定位角 + 时序线 + 种子化数据模块），
 * 各渠道以 id 为种子，图案互不相同以便肉眼区分。导出真实收款码后，
 * 替换 public/tip/ 下同名文件即可（或改 src/features/support/channels.ts 的 qrSrc）。
 *
 * 运行：node scripts/tip-placeholder-qr.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SIZE = 25
const QUIET = 2
const VIEW = SIZE + QUIET * 2
// 支付宝 / 微信已换真实码图（alipay.jpg / wxpay.png）；占位码仅剩公众号。
const CHANNELS = ['official']

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedFrom(id) {
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

/** 7x7 定位角：外黑环 + 白环 + 3x3 黑心 */
function finderInto(grid, r0, c0) {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
      grid[r0 + r][c0 + c] = ring !== 2
    }
  }
}

function svgFor(id) {
  const rand = mulberry32(seedFrom(id))
  const grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(false))
  finderInto(grid, 0, 0)
  finderInto(grid, 0, SIZE - 7)
  finderInto(grid, SIZE - 7, 0)
  for (let i = 8; i < SIZE - 8; i++) {
    grid[6][i] = i % 2 === 0
    grid[i][6] = i % 2 === 0
  }
  const inFinder = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= SIZE - 8) || (r >= SIZE - 8 && c < 8)
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (inFinder(r, c) || r === 6 || c === 6) continue
      grid[r][c] = rand() < 0.47
    }
  }
  let d = ''
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (grid[r][c]) d += `M${c + QUIET} ${r + QUIET}h1v1h-1z`
    }
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW} ${VIEW}" shape-rendering="crispEdges">`,
    `<rect width="${VIEW}" height="${VIEW}" fill="#ffffff"/>`,
    `<path d="${d}" fill="#111111"/>`,
    `</svg>`,
    '',
  ].join('')
}

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tip')
mkdirSync(outDir, { recursive: true })
for (const id of CHANNELS) {
  const file = join(outDir, `${id}.svg`)
  writeFileSync(file, svgFor(id), 'utf8')
  console.log(`wrote ${file}`)
}