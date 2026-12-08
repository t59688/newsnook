/**
 * 一次性解码 public/tip/ 下的收款码图，取出码内编码的地址（launchUrl）。
 *
 * dev-only：jsqr / pngjs / jpeg-js 三个零依赖小包只服务于本脚本，不进生产包体。
 * 换码后重跑本脚本即可刷新 channels.ts 的 launchUrl。
 *
 * 运行：node scripts/decode-tip-qrs.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'

const tipDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tip')

function rgbaFrom(file) {
  const ext = extname(file).toLowerCase()
  const raw = readFileSync(file)
  if (ext === '.png') {
    const png = PNG.sync.read(raw)
    return { data: png.data, width: png.width, height: png.height }
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    const jpegImg = jpeg.decode(raw, { useTArray: true })
    return { data: jpegImg.data, width: jpegImg.width, height: jpegImg.height }
  }
  throw new Error(`unsupported image: ${file}`)
}

for (const name of ['alipay.jpg', 'wxpay.png', 'gzh.png']) {
  const file = join(tipDir, name)
  let result = null
  try {
    const { data, width, height } = rgbaFrom(file)
    result = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width, height)
  } catch (error) {
    console.log(`${name}: ERROR ${error instanceof Error ? error.message : String(error)}`)
    continue
  }
  console.log(`${name}: ${result ? result.data : 'no QR found'}`)
}