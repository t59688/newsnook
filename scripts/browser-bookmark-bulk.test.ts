import assert from 'node:assert/strict'
import test from 'node:test'
import * as bookmarks from '../src/features/browser/browserBookmarkLibrary'
import type { BrowserBookmarkLibrary } from '../src/features/browser/browserBookmarkLibrary'

const { addBulkBookmarks, previewBulkBookmarks } = bookmarks

const library: BrowserBookmarkLibrary = {
  version: 2,
  folders: [{ id: 'reading', name: '阅读', parentId: null, createdAt: 1 }],
  bookmarks: [{ title: '已收藏', url: 'https://example.com/', folderId: null, time: 1 }],
}

test('parses lines and both comma styles without corrupting commas inside URL parameters', () => {
  const text = [
    'https://EXAMPLE.com, https://news.example/a?tags=a,b，docs.example',
    'HTTPS://NEWS.EXAMPLE/a?tags=a,b',
    'https://wiki.example/学习',
    'not a url, ftp://example.org, https://user:pass@example.org/path',
  ].join('\n')
  const preview = previewBulkBookmarks(library, text)
  assert.deepEqual(preview.items.map(x => x.status), ['existing', 'ready', 'ready', 'duplicate', 'ready', 'invalid', 'invalid', 'invalid'])
  assert.deepEqual(preview.items.filter(x => x.status === 'ready').map(x => x.url), [
    'https://news.example/a?tags=a,b', 'https://docs.example/', 'https://wiki.example/%E5%AD%A6%E4%B9%A0',
  ])
  const result = addBulkBookmarks(library, text, 'reading', 100)
  assert.equal(result.bookmarks.length, 4)
  assert.deepEqual(result.bookmarks.slice(0, 3).map(x => [x.title, x.folderId]),
    [['news.example', 'reading'], ['docs.example', 'reading'], ['wiki.example', 'reading']])
  assert.deepEqual(result.bookmarks[3], library.bookmarks[0])
  assert.equal(library.bookmarks.length, 1)
})

test('does not silently evict existing bookmarks at capacity', () => {
  const full = { ...library, bookmarks: Array.from({ length: 499 }, (_, i) => ({
    title: String(i), url: 'https://prior.example/' + i, time: 1, folderId: null,
  })) }
  const text = 'one.example,two.example'
  assert.deepEqual(previewBulkBookmarks(full, text).items.map(x => x.status), ['ready', 'capacity'])
  const after = addBulkBookmarks(full, text, null, 100)
  assert.equal(after.bookmarks.length, 500)
  assert.deepEqual(after.bookmarks.slice(1), full.bookmarks)
  assert.equal(addBulkBookmarks(after, 'three.example', null), after)
  assert.throws(() => addBulkBookmarks(library, 'one.example', 'missing'), /不存在/)
})

test('canonicalizes bare domains, allows IP with a port, and rejects unsupported protocols', () => {
  const text = '127.0.0.1:8080/path, [::1]:8181, javascript:alert(0), https://valid.example/query?numbers=1,2,3'
  const preview = previewBulkBookmarks(library, text)
  assert.deepEqual(preview.items.map(x => x.status), ['ready', 'ready', 'invalid', 'ready'])
  assert.equal(preview.items[3].url, 'https://valid.example/query?numbers=1,2,3')
  assert.equal(previewBulkBookmarks(library, '\n，,  ').items.length, 0)
  assert.deepEqual(previewBulkBookmarks(library, 'https://first.example/path,second.example/path').items.map(x => x.url),
    ['https://first.example/path', 'https://second.example/path'])
  assert.equal(previewBulkBookmarks(library, 'x'.repeat(60_001)).tooLong, true)
})
