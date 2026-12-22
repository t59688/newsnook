import { parseHTML } from 'linkedom'
import type { ArticleImageLoading } from './articleImagePolicy'

import { DEFERRED_SRC_ATTR, DEFERRED_POSTER_ATTR, deferredHostLabel, applyDeferredHostPhase, type DeferredHostPhase } from './deferredMediaState'
export * from './deferredMediaState'

function isBadge(img: Element): boolean {
  return img.getAttribute('data-reader-role') === 'badge'
}

function isRelatedCover(img: Element): boolean {
  return img.getAttribute('data-reader-role') === 'related-image'
}

function wrapHost(el: Element, phase: DeferredHostPhase): void {
  const doc = el.ownerDocument
  const host = doc.createElement('button')
  host.setAttribute('type', 'button')
  host.setAttribute('data-no-page-tap', '')
  host.setAttribute('data-reader-deferred', '')
  host.className = 'reader-deferred-host'
  const caption = doc.createElement('span')
  caption.className = 'reader-deferred-label'
  caption.textContent = deferredHostLabel(phase)
  el.replaceWith(host)
  host.append(caption, el)
  applyDeferredHostPhase(host, phase)
}

function deferImage(
  img: Element,
  unlocked: ReadonlySet<string>,
  phases: ReadonlyMap<string, DeferredHostPhase>,
  playableSrcByUrl: ReadonlyMap<string, string>,
  articlePolicy = false,
): void {
  if (!articlePolicy && (isBadge(img) || isRelatedCover(img))) return
  const picture = articlePolicy ? img.closest('picture') : null
  const src = articlePolicy ? articleImageUrl(img, picture) : img.getAttribute('src')
  if (!src || src.startsWith('data:') || src.startsWith('blob:')) return
  if (picture) picture.replaceWith(img)
  if (articlePolicy) img.removeAttribute('srcset')
  if (unlocked.has(src)) {
    const playable = playableSrcByUrl.get(src)
    if (articlePolicy || (playable && playable !== src)) {
      img.setAttribute('src', playable || src)
      img.removeAttribute('srcset')
    }
    return
  }
  img.setAttribute(DEFERRED_SRC_ATTR, src)
  img.removeAttribute('src')
  img.removeAttribute('srcset')
  wrapHost(img, phases.get(src) ?? 'idle')
}

function deferAudio(audio: Element, unlocked: ReadonlySet<string>): void {
  const src = audio.getAttribute('src') || audio.querySelector('source')?.getAttribute('src') || ''
  if (src && unlocked.has(src)) return
  if (src) {
    audio.setAttribute(DEFERRED_SRC_ATTR, src)
    audio.removeAttribute('src')
  }
  for (const source of Array.from(audio.querySelectorAll('source'))) {
    const nested = source.getAttribute('src')
    if (!nested) continue
    if (!audio.getAttribute(DEFERRED_SRC_ATTR)) audio.setAttribute(DEFERRED_SRC_ATTR, nested)
    source.removeAttribute('src')
  }
}

function deferVideo(video: Element, unlocked: ReadonlySet<string>): void {
  const src = video.getAttribute('src') || video.querySelector('source')?.getAttribute('src') || ''
  const poster = video.getAttribute('poster') || ''
  if (src && unlocked.has(src)) return
  if (src) {
    video.setAttribute(DEFERRED_SRC_ATTR, src)
    video.removeAttribute('src')
  }
  for (const source of Array.from(video.querySelectorAll('source'))) {
    const nested = source.getAttribute('src')
    if (!nested) continue
    if (!video.getAttribute(DEFERRED_SRC_ATTR)) video.setAttribute(DEFERRED_SRC_ATTR, nested)
    source.removeAttribute('src')
  }
  if (poster) {
    video.setAttribute(DEFERRED_POSTER_ATTR, poster)
    video.removeAttribute('poster')
  }
}

export function deferMediaInHtml(
  html: string,
  unlockedUrls: ReadonlySet<string>,
  phases: ReadonlyMap<string, DeferredHostPhase> = new Map(),
  playableSrcByUrl: ReadonlyMap<string, string> = new Map(),
): string {
  const { document } = parseHTML(`<div id="newsnook-defer">${html}</div>`)
  const root = document.getElementById('newsnook-defer')
  if (!root) return html
  for (const img of Array.from(root.querySelectorAll('img'))) {
    deferImage(img, unlockedUrls, phases, playableSrcByUrl)
  }
  for (const video of Array.from(root.querySelectorAll('video'))) deferVideo(video, unlockedUrls)
  for (const audio of Array.from(root.querySelectorAll('audio'))) deferAudio(audio, unlockedUrls)
  return root.innerHTML
}

function firstNetworkSrcset(raw: string | null): string | null {
  if (!raw) return null
  // An image URL can contain commas. The descriptor begins at whitespace.
  return raw.trim().match(/^(https?:\/\/[^\s]+)/i)?.[1]?.replace(/,$/, '') ?? null
}

function articleImageUrl(img: Element, picture = img.closest('picture')): string | null {
  return img.getAttribute('src') || firstNetworkSrcset(img.getAttribute('srcset')) ||
    firstNetworkSrcset(picture?.querySelector('source[srcset]')?.getAttribute('srcset') ?? null)
}

type ArticleMediaPresentation = {
  images: ArticleImageLoading
  autoLoadAv: boolean
  unlockedUrls?: ReadonlySet<string>
  phases?: ReadonlyMap<string, DeferredHostPhase>
  playableSrcByUrl?: ReadonlyMap<string, string>
  requiresNativeImage?: (url: string) => boolean
}

function replaceWithImageDescription(element: Element, alt: string | null): void {
  if (!alt?.trim() || element.closest('figure')?.querySelector('figcaption')?.textContent?.trim() === alt.trim()) {
    element.remove()
    return
  }
  const text = element.ownerDocument.createElement('span')
  text.className = 'reader-image-alternative'
  text.textContent = alt.trim()
  element.replaceWith(text)
}

function removeArticleImageRequests(root: Element): void {
  for (const picture of Array.from(root.querySelectorAll('picture'))) {
    replaceWithImageDescription(picture, picture.querySelector('img')?.getAttribute('alt') ?? null)
  }
  for (const img of Array.from(root.querySelectorAll('img, input[type=image]'))) {
    replaceWithImageDescription(img, img.getAttribute('alt'))
  }
  removeAutomaticImagePaint(root)
}

function removeAutomaticImagePaint(root: Element): void {
  for (const iframe of Array.from(root.querySelectorAll('iframe[src]'))) {
    // Embedded sites can load their own images independently of the article DOM.
    const url = iframe.getAttribute('src')
    if (!url || !/^https?:/i.test(url)) {
      iframe.remove()
      continue
    }
    const link = iframe.ownerDocument.createElement('a')
    link.setAttribute('href', url)
    link.textContent = '打开嵌入内容'
    iframe.replaceWith(link)
  }
  for (const element of Array.from(root.querySelectorAll('image, svg use'))) {
    const target = element.getAttribute('href') ?? element.getAttribute('xlink:href')
    if (element.localName === 'image' || !target?.startsWith('#')) element.remove()
  }
  for (const element of Array.from(root.querySelectorAll('[poster], [data-deferred-poster], [background], [style]'))) {
    element.removeAttribute('poster')
    element.removeAttribute(DEFERRED_POSTER_ATTR)
    element.removeAttribute('background')
    if (/(?:\burl\s*\(|image-set\s*\(|\\)/i.test(element.getAttribute('style') || '')) element.removeAttribute('style')
  }
}

/** Transform only the rendered document; never mutate the canonical/cache HTML. */
export function prepareArticleMediaHtml(html: string, options: ArticleMediaPresentation): string {
  const {
    images, autoLoadAv, unlockedUrls = new Set<string>(), phases = new Map(),
    playableSrcByUrl = new Map(), requiresNativeImage,
  } = options
  if (!html || (images === 'auto' && autoLoadAv && !requiresNativeImage)) return html
  const { document } = parseHTML(`<div id="newsnook-defer">${html}</div>`)
  const root = document.getElementById('newsnook-defer')
  if (!root) return html

  if (images === 'none') {
    removeArticleImageRequests(root)
  } else {
    for (const img of Array.from(root.querySelectorAll('img'))) {
      const url = articleImageUrl(img)
      if (images === 'tap' || (url && requiresNativeImage?.(url))) {
        deferImage(img, unlockedUrls, phases, playableSrcByUrl, true)
      }
    }
    // A publisher may use a picture with no usable img fallback.
    if (images === 'tap') {
      removeAutomaticImagePaint(root)
      for (const source of Array.from(root.querySelectorAll('picture source[srcset]'))) source.removeAttribute('srcset')
    }
  }
  if (!autoLoadAv) {
    for (const video of Array.from(root.querySelectorAll('video'))) deferVideo(video, unlockedUrls)
    for (const audio of Array.from(root.querySelectorAll('audio'))) deferAudio(audio, unlockedUrls)
  }
  return root.innerHTML
}
