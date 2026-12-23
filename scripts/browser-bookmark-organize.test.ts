import assert from 'node:assert/strict'
import test from 'node:test'
import type { BrowserBookmarkLibrary } from '../src/features/browser/browserBookmarkLibrary'
import {
  applyBookmarkOrganization,
  bookmarkCategoryLabel,
  bookmarkSiteGroupKey,
  planBookmarkOrganization,
} from '../src/features/browser/browserBookmarkOrganize'

test('extracts concise site group keys across subdomains, multipart suffixes, and IPs', () => {
  assert.equal(bookmarkSiteGroupKey('https://www.github.com/trending'), 'github.com')
  assert.equal(bookmarkSiteGroupKey('https://m.bilibili.com/video/BV1xx'), 'bilibili.com')
  assert.equal(bookmarkSiteGroupKey('https://docs.gimytv.io/eps/1'), 'gimytv.io')
  assert.equal(bookmarkSiteGroupKey('https://news.bbc.co.uk/world'), 'bbc.co.uk')
  assert.equal(bookmarkSiteGroupKey('https://www.gov.com.cn/index'), 'gov.com.cn')
  assert.equal(bookmarkSiteGroupKey('http://127.0.0.1:8080/media'), '127.0.0.1')
  assert.equal(bookmarkSiteGroupKey('http://localhost:3000/'), 'localhost')
})

test('maps known hosts to Chinese categories', () => {
  assert.equal(bookmarkCategoryLabel('https://github.com/t59688/newsnook'), '代码与开发')
  assert.equal(bookmarkCategoryLabel('https://gimytv.io/eps/202618308-hd.html'), '影音与娱乐')
  assert.equal(bookmarkCategoryLabel('https://chatgpt.com/'), 'AI 与效率')
  assert.equal(bookmarkCategoryLabel('https://zh.wikipedia.org/wiki/Test'), '资讯与阅读')
  assert.equal(bookmarkCategoryLabel('https://www.google.com/search?q=test'), '搜索与工具')
  assert.equal(bookmarkCategoryLabel('https://unknown-site.example/'), null)
})

test('organizes bookmarks by site without deleting data and reuses existing folders', () => {
  let seq = 0
  const makeId = () => `f_auto_${++seq}`
  const library: BrowserBookmarkLibrary = {
    version: 2,
    folders: [
      { id: 'f_existing', name: 'GitHub.com', parentId: null, createdAt: 1 },
      { id: 'f_custom', name: '我的收藏', parentId: null, createdAt: 2 },
    ],
    bookmarks: [
      { url: 'https://gimytv.io/eps/1.html', title: '剧集 1', time: 10, folderId: null },
      { url: 'https://gimytv.io/eps/2.html', title: '剧集 2', time: 11, folderId: null },
      { url: 'https://github.com/a', title: 'Repo A', time: 12, folderId: null },
      { url: 'https://one-off.example/', title: '单条网站', time: 13, folderId: null },
      { url: 'https://gimytv.io/eps/3.html', title: '已有目录剧集', time: 14, folderId: 'f_custom' },
    ],
  }

  const plan = planBookmarkOrganization(library, { mode: 'site', onlyCurrentFolder: true, minGroupSize: 2 })
  assert.equal(plan.movedCount, 3)
  assert.equal(plan.newFolderCount, 1)
  assert.deepEqual(
    plan.groups.map(g => [g.folderName, g.isNew, g.urls.length]),
    [['gimytv.io', true, 2], ['GitHub.com', false, 1]],
  )

  const next = applyBookmarkOrganization(library, plan, null, 100, makeId)
  assert.equal(next.bookmarks.length, 5)
  assert.equal(next.folders.length, 3)
  assert.equal(library.folders.length, 2, 'input library remains immutable')
  assert.equal(next.bookmarks.find(b => b.url.endsWith('/eps/1.html'))?.folderId, 'f_auto_1')
  assert.equal(next.bookmarks.find(b => b.url.endsWith('/github.com/a'))?.folderId, 'f_existing')
  assert.equal(next.bookmarks.find(b => b.url.endsWith('/one-off.example/'))?.folderId, null)
  assert.equal(next.bookmarks.find(b => b.url.endsWith('/eps/3.html'))?.folderId, 'f_custom')

  const includeNestedPlan = planBookmarkOrganization(next, { mode: 'site', onlyCurrentFolder: false, minGroupSize: 2 })
  assert.equal(includeNestedPlan.movedCount, 1)
  assert.equal(includeNestedPlan.newFolderCount, 0)
  assert.equal(includeNestedPlan.groups[0].folderName, 'gimytv.io')
})

test('organizes bookmarks by category and skips unmatched sites', () => {
  let seq = 0
  const library: BrowserBookmarkLibrary = {
    version: 2,
    folders: [],
    bookmarks: [
      { url: 'https://github.com/a', title: 'GH', time: 1, folderId: null },
      { url: 'https://gimytv.io/eps/1.html', title: 'EP1', time: 2, folderId: null },
      { url: 'https://chatgpt.com/', title: 'ChatGPT', time: 3, folderId: null },
      { url: 'https://random-unmatched.example/', title: 'Other', time: 4, folderId: null },
    ],
  }
  const plan = planBookmarkOrganization(library, { mode: 'category', onlyCurrentFolder: true })
  assert.equal(plan.movedCount, 3)
  assert.equal(plan.newFolderCount, 3)
  assert.equal(plan.skippedCount, 1)
  const next = applyBookmarkOrganization(library, plan, null, 200, () => `f_cat_${++seq}`)
  assert.equal(next.bookmarks.length, 4)
  assert.equal(next.bookmarks.find(b => b.url.includes('random-unmatched'))?.folderId, null)
})
