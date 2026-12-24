/** Discourse previews are generated metadata, not author-defined hyperlinks. */
type ResolveUrl = (value: string | null) => string | undefined
const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim()

export function linuxDoOneboxHref(box: Element, resolve: ResolveUrl): string | undefined {
  const title = box.querySelector('.onebox-body h1, .onebox-body h2, .onebox-body h3, .onebox-body h4, article h3, article h4')
  const body = box.querySelector('.onebox-body, article')
  const candidates = [
    box.getAttribute('data-onebox-src'),
    title?.querySelector('a[href]')?.getAttribute('href'),
    title?.closest('a[href]')?.getAttribute('href'),
    body?.querySelector('a[href]')?.getAttribute('href'),
    box.querySelector('a[href]')?.getAttribute('href'),
  ]
  for (const value of candidates) {
    const href = resolve(value ?? null)
    if (href) return href
  }
  return undefined
}

function githubCaption(href: string): string | undefined {
  try {
    const url = new URL(href)
    if (!['github.com','www.github.com'].includes(url.hostname.toLowerCase())) return
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (parts.length < 2 || !parts.slice(0, 2).every(part => /^[\w.-]+$/.test(part))) return
    const repo = parts.slice(0, 2).join('/')
    if (parts.length === 2) return `GitHub · ${repo}`
    if (parts[2] === 'issues' && /^\d+$/.test(parts[3] ?? '')) return `${repo} · #${parts[3]}`
    if (parts[2] === 'pull' && /^\d+$/.test(parts[3] ?? '')) return `${repo} · PR #${parts[3]}`
    if (parts[2] === 'releases') {
      if (parts[3] === 'tag' && parts[4]) return `${repo} · ${parts.slice(4).join('/')}`
      if (parts.length === 3 || parts[3] === 'latest') return `${repo} · Releases`
    }
  } catch { /* malformed URL or percent escaping */ }
  return undefined
}

export function formatLinuxDoInlineOnebox(anchor: Element, resolve: ResolveUrl): void {
  const href = resolve(anchor.getAttribute('href'))
  const label = clean(anchor.textContent)
  if (!href || !label || anchor.querySelector('img, video, audio, svg')) return
  anchor.setAttribute('data-linuxdo-role', 'inline-onebox')
  // The title is also used in Markdown export; the original expanded metadata
  // is not lost if a generated GitHub label is shortened on-screen.
  anchor.setAttribute('title', label)
  const compact = githubCaption(href)
  if (compact) anchor.textContent = compact
}

function semanticNode(doc: Document, tag: string, role: string, text?: string): Element {
  const node = doc.createElement(tag)
  node.setAttribute('data-linuxdo-role', role)
  if (text) node.textContent = text
  return node
}

/**
 * Normalize metadata-only previews to one accessible link plus an optional
 * thumbnail sibling. Preserve the server's original DOM for rich oneboxes
 * (embeds, code, structured lists, extra links, multiple images etc.).
 */
export function formatLinuxDoOnebox(box: Element, href: string | undefined, resolve: ResolveUrl): void {
  if (!href) return
  const body = box.querySelector('[data-linuxdo-role="onebox-body"]')
  const heading = body?.querySelector('[data-linuxdo-role="onebox-title"]')
  const title = clean(heading?.textContent)
  if (!body || !heading || !title) return
  if (body.querySelector('video, audio, iframe, table, ul, ol, pre, code, details, svg, .onebox, .poll, .attachment')) return
  const images = Array.from(body.querySelectorAll('img'))
  if (images.length > 1) return
  // A preview with a different author/category/reference link is not a simple
  // one-link card. The fallback keeps the secondary action and all its content.
  if (Array.from(body.querySelectorAll('a[href]')).some(a => resolve(a.getAttribute('href')) !== href)) return
  const desc = Array.from(body.querySelectorAll('p')).map(p => clean(p.textContent)).filter(Boolean)
  const remaining = body.cloneNode(true) as Element
  remaining.querySelectorAll('[data-linuxdo-role="onebox-title"], p, img').forEach(el => el.remove())
  if (clean(remaining.textContent)) return
  // Keep only plain metadata text on the compact card. Rich inline author
  // markup within paragraph text (including emoji) stays with the fallback.
  if (body.querySelector('p img, p a[href]')) return

  const doc = box.ownerDocument
  const source = box.querySelector('[data-linuxdo-role="onebox-source"]')
  const hostname = new URL(href).hostname.replace(/^www\./, '')
  const sourceText = clean(source?.textContent)
  const site = sourceText && sourceText.length <= 36 && !sourceText.includes('://') && sourceText !== hostname
    ? `${sourceText} · ${hostname}` : hostname

  const copy = semanticNode(doc, 'a', 'onebox-card')
  copy.setAttribute('href', href)
  copy.setAttribute('title', title)
  const sourceRow = semanticNode(doc, 'span', 'onebox-source')
  sourceRow.append(semanticNode(doc, 'span', 'onebox-source-text', site))
  copy.append(sourceRow, semanticNode(doc, 'span', 'onebox-title', title))
  if (desc.length) copy.append(semanticNode(doc, 'span', 'onebox-description', desc.join(' ')))
  box.textContent = ''
  box.setAttribute('data-linuxdo-onebox-layout', 'compact')
  box.append(copy)
  const image = images[0]
  if (image && resolve(image.getAttribute('src'))) {
    const thumbnail = semanticNode(doc, 'span', 'onebox-thumbnail')
    // It is a sibling of the anchor because image-load policy can insert its
    // own button into this slot. Avoid nesting interactive elements.
    thumbnail.append(image)
    box.append(thumbnail)
  }
}
