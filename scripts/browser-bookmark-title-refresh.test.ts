import assert from 'node:assert/strict'
import test from 'node:test'
import { refreshBookmarkTitles, readBookmarkTitle, titleFromBookmarkHead } from '../src/features/browser/browserBookmarkTitles'
import { applyBookmarkTitleChanges, type BrowserBookmarkLibrary } from '../src/features/browser/browserBookmarkLibrary'

const bookmarks = Array.from({length: 11}, (_, n) => ({
  url: 'https://example.org/notebook/' + n, title: '原始标题 ' + n, time: n + 100, folderId: n % 2 === 0 ? null : 'folder',
}))
const library: BrowserBookmarkLibrary = {version: 2, bookmarks, folders: [{id:'folder',name:'手记',parentId:null,createdAt:12}]}

test('title is decoded as text; error gates, blank pages and body title are not applied', () => {
  assert.equal(titleFromBookmarkHead('<head><title>日本語　 A &amp; B</title></head>'), '日本語 A & B')
  assert.equal(titleFromBookmarkHead('<head><meta property="og:title" content="显示标题 &quot;测试&quot;"></head>'), '显示标题 "测试"')
  assert.equal(titleFromBookmarkHead('<head><title>Just a moment…</title><meta property="og:title" content="Ignore"></head>'), undefined)
  assert.equal(titleFromBookmarkHead('<body><title>body text</title></body>'), undefined)
  assert.equal(titleFromBookmarkHead('<head><title>Read this later</title><meta http-equiv="refresh" content="0;url=/login"></head>'), undefined)
})

test('refresh is bounded, deduplicates items, reports partial success and preserves failed titles', async () => {
  let active = 0
  let peak = 0
  const calls: string[] = []
  const events: number[] = []
  const results = await refreshBookmarkTitles([...bookmarks, bookmarks[0]], async (url) => {
    calls.push(url); peak = Math.max(peak, ++active)
    await new Promise(resolve => setTimeout(resolve, 4)); active--
    if (url.endsWith('/2')) throw new Error('404')
    if (url.endsWith('/1')) return '原始标题 1'
    return '网页当前标题'
  }, new AbortController().signal, (done) => {events.push(done)})
  assert.equal(calls.length, bookmarks.length)
  assert.ok(peak > 1 && peak <= 3)
  assert.equal(events.at(-1), bookmarks.length)
  assert.equal(results.filter(x => x.status === 'updated').length, 9)
  assert.equal(results.filter(x => x.status === 'unchanged').length, 1)
  assert.equal(results.filter(x => x.status === 'unavailable').length, 1)
  const next = applyBookmarkTitleChanges(library, results)
  assert.equal(next.bookmarks[0].title, '网页当前标题')
  assert.equal(next.bookmarks[2].title, bookmarks[2].title)
  assert.equal(next.bookmarks[0].time, bookmarks[0].time)
  assert.deepEqual(next.bookmarks.map(x => [x.url,x.time,x.folderId]), bookmarks.map(x => [x.url,x.time,x.folderId]))
  assert.equal(next.folders, library.folders)
  const concurrent = {...library, bookmarks: [{...bookmarks[0],title:'手改的名称'}, ...bookmarks.slice(1)]}
  assert.equal(applyBookmarkTitleChanges(concurrent, results).bookmarks[0].title, '手改的名称')
})

test('cancellation stops dispatching new network calls', async () => {
  const controller = new AbortController()
  let calls=0
  await assert.rejects(refreshBookmarkTitles(bookmarks, async () => {
    calls++
    if (calls === 1) controller.abort()
    return '新标题'
  },controller.signal), {name:'AbortError'})
  assert.equal(calls,1)
})

test('web only contacts the chosen origin, without credentials, referrer or remote proxy', async () => {
  const seen: Array<{url: string; init?: RequestInit}> = []
  const url = 'https://example.org/actual'
  const title = await readBookmarkTitle(url,new AbortController().signal,{
    native:false, fetcher:async (input,init) => {
      seen.push({url:String(input),init})
      return new Response('<head><title>更新书签</title></head>掉落', {headers:{'content-type':'text/html;charset=utf-8'}})
    },
  })
  assert.equal(title, '更新书签')
  assert.equal(seen[0].url,url)
  assert.equal(seen[0].init?.credentials,'omit')
  assert.equal(seen[0].init?.referrerPolicy,'no-referrer')
  assert.equal(await readBookmarkTitle('https://username:secret@example.org/',new AbortController().signal,{
    native:false, fetcher:async () => {throw new Error('must not contact credentials-bearing URL')},
  }), undefined)
})
