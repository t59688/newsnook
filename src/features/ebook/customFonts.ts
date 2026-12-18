/** Local custom font storage (TTF / OTF / WOFF2) via IndexedDB + CSS FontFace API. */

export type CustomFontEntry = {
  id: string
  name: string
  family: string
  size: number
  addedAt: number
}

type StoredFontRecord = CustomFontEntry & { blob: Blob }

const DB_NAME = 'newsnook:ebook-custom-fonts'
const STORE = 'fonts'
const MAX_FONT_BYTES = 32 * 1024 * 1024
const FONT_EXT = /\.(ttf|otf|woff2|woff)$/i

let conn: Promise<IDBDatabase> | undefined
const loadedFamilies = new Map<string, string>()

function openFontDb(): Promise<IDBDatabase> {
  if (!conn) {
    conn = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('当前环境不支持保存自定义字体。'))
        return
      }
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: 'id' })
        }
      }
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); conn = undefined }
        resolve(req.result)
      }
    }).catch((err: unknown) => { conn = undefined; throw err })
  }
  return conn
}

function idbReq<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function listCustomFonts(): Promise<CustomFontEntry[]> {
  try {
    const db = await openFontDb()
    const tx = db.transaction([STORE], 'readonly')
    const all = await idbReq<StoredFontRecord[]>(tx.objectStore(STORE).getAll())
    return all
      .map(({ id, name, family, size, addedAt }) => ({ id, name, family, size, addedAt }))
      .sort((a, b) => b.addedAt - a.addedAt)
  } catch {
    return []
  }
}

export async function importCustomFont(file: File): Promise<CustomFontEntry> {
  if (!FONT_EXT.test(file.name)) {
    throw new Error('仅支持 TTF、OTF 或 WOFF2 字体文件。')
  }
  if (file.size <= 0 || file.size > MAX_FONT_BYTES) {
    throw new Error('字体文件大小需在 32 MB 以内。')
  }
  const id = crypto.randomUUID()
  const cleanName = file.name.replace(FONT_EXT, '').trim().slice(0, 48) || '自定义字体'
  const family = `NewsNookCustomFont_${id.slice(0, 8)}`
  const buffer = await file.arrayBuffer()
  const face = new FontFace(family, buffer)
  await face.load()
  document.fonts.add(face)
  loadedFamilies.set(id, family)

  const record: StoredFontRecord = {
    id,
    name: cleanName,
    family,
    size: file.size,
    addedAt: Date.now(),
    blob: new Blob([buffer], { type: file.type || 'font/ttf' }),
  }
  const db = await openFontDb()
  const tx = db.transaction([STORE], 'readwrite')
  await idbReq(tx.objectStore(STORE).put(record))
  return { id: record.id, name: record.name, family: record.family, size: record.size, addedAt: record.addedAt }
}

export async function ensureCustomFontLoaded(id: string): Promise<string | null> {
  if (!id) return null
  const cached = loadedFamilies.get(id)
  if (cached) return cached
  try {
    const db = await openFontDb()
    const tx = db.transaction([STORE], 'readonly')
    const record = await idbReq<StoredFontRecord | undefined>(tx.objectStore(STORE).get(id))
    if (!record) return null
    const buffer = await record.blob.arrayBuffer()
    const face = new FontFace(record.family, buffer)
    await face.load()
    document.fonts.add(face)
    loadedFamilies.set(id, record.family)
    return record.family
  } catch {
    return null
  }
}

export async function removeCustomFont(id: string): Promise<void> {
  loadedFamilies.delete(id)
  const db = await openFontDb()
  const tx = db.transaction([STORE], 'readwrite')
  await idbReq(tx.objectStore(STORE).delete(id))
}
