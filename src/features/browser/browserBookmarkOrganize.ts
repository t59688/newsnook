import {
  newBookmarkFolderId,
  type BrowserBookmark,
  type BrowserBookmarkFolder,
  type BrowserBookmarkLibrary,
} from './browserBookmarkLibrary'

export type BookmarkOrganizeMode = 'site' | 'category'

export interface BookmarkOrganizeOptions {
  mode: BookmarkOrganizeMode
  /** Target parent folder where organized folders live (`null` = root). */
  parentId?: string | null
  /** When true, only organize bookmarks currently sitting directly in `parentId`. */
  onlyCurrentFolder?: boolean
  /** For `site` mode, require at least this many bookmarks on the same site to create/use a folder. */
  minGroupSize?: number
}

export interface BookmarkOrganizeGroup {
  folderName: string
  existingFolderId: string | null
  urls: string[]
  isNew: boolean
}

export interface BookmarkOrganizePlan {
  groups: BookmarkOrganizeGroup[]
  movedCount: number
  newFolderCount: number
  skippedCount: number
}

const MULTI_PART_SUFFIXES = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
  'com.hk', 'org.hk', 'edu.hk',
  'com.tw', 'org.tw', 'edu.tw',
  'com.au', 'net.au', 'org.au',
  'com.sg', 'co.kr', 'com.br',
])

const CATEGORY_RULES: { name: string; domains: readonly string[] }[] = [
  {
    name: '代码与开发',
    domains: [
      'github.com', 'gitlab.com', 'gitee.com', 'bitbucket.org',
      'stackoverflow.com', 'stackexchange.com', 'developer.mozilla.org', 'mdn.io',
      'npmjs.com', 'pypi.org', 'crates.io', 'pkg.go.dev', 'react.dev', 'vuejs.org',
      'nextjs.org', 'vitejs.dev', 'typescriptlang.org', 'rust-lang.org', 'go.dev',
      'v2ex.com', 'juejin.cn', 'csdn.net', 'cnblogs.com', 'segmentfault.com',
      'linux.do', 'news.ycombinator.com', 'hackernews.com',
    ],
  },
  {
    name: '影音与娱乐',
    domains: [
      'bilibili.com', 'youtube.com', 'youtu.be', 'vimeo.com', 'twitch.tv',
      'netflix.com', 'gimytv.io', 'douban.com', 'iqiyi.com', 'youku.com',
      'v.qq.com', 'spotify.com', 'music.163.com', 'y.qq.com', 'imdb.com',
    ],
  },
  {
    name: 'AI 与效率',
    domains: [
      'chatgpt.com', 'openai.com', 'claude.ai', 'anthropic.com',
      'gemini.google.com', 'perplexity.ai', 'huggingface.co', 'deepseek.com',
      'kimi.moonshot.cn', 'notion.so', 'linear.app', 'figma.com', 'sspai.com',
      'feishu.cn', 'larksuite.com', 'wolai.com', 'obsidian.md',
    ],
  },
  {
    name: '资讯与阅读',
    domains: [
      'zhihu.com', 'wikipedia.org', 'theverge.com', 'techcrunch.com', 'arstechnica.com',
      'bbc.com', 'bbc.co.uk', 'reuters.com', 'nytimes.com', 'theguardian.com',
      'substack.com', 'medium.com', 'mp.weixin.qq.com', '36kr.com', 'ithome.com',
      'solidot.org', 'huxiu.com', 'infoq.cn', 'ruanyifeng.com', 'zaobao.com',
    ],
  },
  {
    name: '搜索与工具',
    domains: [
      'google.com', 'bing.com', 'baidu.com', 'duckduckgo.com', 'kagi.com',
      'translate.google.com', 'deepl.com', 'map.baidu.com', 'amap.com', 'canva.com',
    ],
  },
  {
    name: '购物与社交',
    domains: [
      'taobao.com', 'tmall.com', 'jd.com', 'amazon.com', 'amazon.cn',
      'pinduoduo.com', 'xiaohongshu.com', 'weibo.com', 'x.com', 'twitter.com',
      'reddit.com', 'threads.net', 'instagram.com', 'tieba.baidu.com',
    ],
  },
]

function isIpOrLocalhost(host: string): boolean {
  if (host === 'localhost') return true
  if (host.startsWith('[') && host.endsWith(']')) return true
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
}

/** Extracts a concise site group label (e.g. `news.example.com` -> `example.com`). */
export function bookmarkSiteGroupKey(url: string): string | null {
  try {
    let host = new URL(url).hostname.toLocaleLowerCase()
    if (!host) return null
    host = host.replace(/^(?:www|m|mobile)\./, '')
    if (isIpOrLocalhost(host)) return host
    const labels = host.split('.').filter(Boolean)
    if (labels.length <= 2) return labels.join('.')
    const lastTwo = labels.slice(-2).join('.')
    if (MULTI_PART_SUFFIXES.has(lastTwo) && labels.length >= 3) {
      return labels.slice(-3).join('.')
    }
    return lastTwo
  } catch {
    return null
  }
}

function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain)
}

/** Maps a URL to a curated Chinese category folder name, or null when unmatched. */
export function bookmarkCategoryLabel(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLocaleLowerCase()
    if (!host) return null
    for (const rule of CATEGORY_RULES) {
      if (rule.domains.some(domain => hostMatchesDomain(host, domain))) {
        return rule.name
      }
    }
    return null
  } catch {
    return null
  }
}

const FOLDER_LIMIT = 1000

/**
 * Computes a non-destructive organization plan for the given library.
 * Never deletes bookmarks or existing folders, and reuses same-name folders
 * under `parentId` (case-insensitive).
 */
export function planBookmarkOrganization(
  library: BrowserBookmarkLibrary,
  options: BookmarkOrganizeOptions,
): BookmarkOrganizePlan {
  const parentId = options.parentId ?? null
  const onlyCurrentFolder = options.onlyCurrentFolder ?? true
  const minGroupSize = Math.max(1, options.minGroupSize ?? (options.mode === 'site' ? 2 : 1))

  const existingByName = new Map<string, BrowserBookmarkFolder>()
  for (const folder of library.folders) {
    if (folder.parentId === parentId) {
      existingByName.set(folder.name.trim().toLocaleLowerCase(), folder)
    }
  }

  const candidates: BrowserBookmark[] = onlyCurrentFolder
    ? library.bookmarks.filter(item => item.folderId === parentId)
    : library.bookmarks

  const buckets = new Map<string, BrowserBookmark[]>()
  for (const bookmark of candidates) {
    const label = options.mode === 'site'
      ? bookmarkSiteGroupKey(bookmark.url)
      : bookmarkCategoryLabel(bookmark.url)
    if (!label) continue
    const list = buckets.get(label)
    if (list) list.push(bookmark)
    else buckets.set(label, [bookmark])
  }

  let availableFolders = Math.max(0, FOLDER_LIMIT - library.folders.length)
  const groups: BookmarkOrganizeGroup[] = []
  let movedCount = 0
  let newFolderCount = 0
  const organizedUrls = new Set<string>()

  const entries = [...buckets.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length
    return a[0].localeCompare(b[0], 'zh-CN')
  })

  for (const [folderName, items] of entries) {
    const existing = existingByName.get(folderName.trim().toLocaleLowerCase()) ?? null
    if (!existing && items.length < minGroupSize) continue
    if (!existing && availableFolders <= 0) continue

    const toMove = items.filter(item => !existing || item.folderId !== existing.id)
    if (!toMove.length) continue

    const isNew = !existing
    if (isNew) {
      availableFolders--
      newFolderCount++
    }
    movedCount += toMove.length
    for (const item of toMove) organizedUrls.add(item.url)
    groups.push({
      folderName: existing ? existing.name : folderName,
      existingFolderId: existing?.id ?? null,
      urls: toMove.map(item => item.url),
      isNew,
    })
  }

  return {
    groups,
    movedCount,
    newFolderCount,
    skippedCount: Math.max(0, candidates.length - organizedUrls.size),
  }
}

/**
 * Applies a previously computed organization plan immutably.
 */
export function applyBookmarkOrganization(
  library: BrowserBookmarkLibrary,
  plan: BookmarkOrganizePlan,
  parentId: string | null = null,
  createdAt = Date.now(),
  makeId: () => string = newBookmarkFolderId,
): BrowserBookmarkLibrary {
  if (!plan.groups.length || !plan.movedCount) return library
  const nextFolders = [...library.folders]
  const targetByUrl = new Map<string, string>()

  for (const group of plan.groups) {
    let folderId = group.existingFolderId
    if (!folderId || !nextFolders.some(folder => folder.id === folderId)) {
      const existing = nextFolders.find(
        folder => folder.parentId === parentId
          && folder.name.trim().toLocaleLowerCase() === group.folderName.trim().toLocaleLowerCase(),
      )
      if (existing) {
        folderId = existing.id
      } else {
        if (nextFolders.length >= FOLDER_LIMIT) continue
        folderId = makeId()
        nextFolders.push({ id: folderId, name: group.folderName, parentId, createdAt })
      }
    }
    for (const url of group.urls) {
      targetByUrl.set(url, folderId)
    }
  }

  if (!targetByUrl.size) return library
  let changed = false
  const nextBookmarks = library.bookmarks.map(bookmark => {
    const nextFolderId = targetByUrl.get(bookmark.url)
    if (nextFolderId === undefined || bookmark.folderId === nextFolderId) return bookmark
    changed = true
    return { ...bookmark, folderId: nextFolderId }
  })

  if (!changed && nextFolders.length === library.folders.length) return library
  return { ...library, folders: nextFolders, bookmarks: nextBookmarks }
}
