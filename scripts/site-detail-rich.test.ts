import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogDetailCardHtml, extractWebCatalogDetailMeta } from '../src/features/catalogEngine/detailMeta'
import { catalogEpisodesHtml, extractDetailEpisodes } from '../src/features/catalogEngine/episodes'
import { extractDomCards } from '../src/features/catalogEngine/extractors/domCards'
import { parseCatalogPage } from '../src/features/siteCatalog/service'
import type { NewsSource } from '../src/sources/registry'
import {
  clearCmsSearchHistory,
  clearCmsWatchHistory,
  getCmsWatchEntry,
  listCmsSearchHistory,
  listCmsWatchHistory,
  recordCmsSearchQuery,
  recordCmsWatch,
} from '../src/features/siteCatalog/watchHistory'
import { sanitizeArticleHtml } from '../src/lib/sanitize'

test('cleans SEO titles and extracts director, actors, rating, area, language, year, and synopsis', () => {
  const html = `<!doctype html><html><head>
    <title>第二个信号_日韩剧_共8集_XX影视_免费在线播放_高清全集_电影网站</title>
    <meta property="og:title" content="第二个信号_日韩剧_共8集_XX影视_免费在线播放" />
    <meta name="description" content="《第二个信号》是由安泰镇导演，由李帝勋,金惠秀主演的电视剧。XX影视为您提供免费无广告。《第二个信号》简介：延续无线电跨时空联手破案设定，讲述神秘信号再次响起后侦破悬案的故事。" />
  </head><body>
    <ul>
      <li>评分：8.7分</li>
      <li>导演：安泰镇</li>
      <li>主演：李帝勋、金惠秀、赵震雄</li>
      <li>类型：悬疑 犯罪 发行地区：韩国 影片对白：韩语</li>
      <li>年份：2026 状态：更新至8集</li>
    </ul>
  </body></html>`

  const meta = extractWebCatalogDetailMeta(html, 'https://example.tv/detail/100')
  assert.equal(meta.title, '第二个信号')
  assert.equal(meta.rating, '8.7')
  assert.equal(meta.director, '安泰镇')
  assert.equal(meta.actors, '李帝勋、金惠秀、赵震雄')
  assert.equal(meta.area, '韩国')
  assert.equal(meta.language, '韩语')
  assert.equal(meta.year, '2026')
  assert.equal(meta.status, '更新至8集')
  assert.match(meta.synopsis ?? '', /^延续无线电跨时空联手破案设定/)
  assert.doesNotMatch(meta.synopsis ?? '', /免费无广告|为您提供/)

  const sanitized = sanitizeArticleHtml(catalogDetailCardHtml(meta))
  assert.match(sanitized, /data-reader-role="catalog-detail"/)
  assert.match(sanitized, /data-reader-role="catalog-rating"/)
  assert.match(sanitized, /★ 8\.7/)
  assert.match(sanitized, /安泰镇/)
})

test('ignores 0.0 ratings and navbar logo h1 tags', () => {
  const html = `<!doctype html><html><head>
    <title>《杯雪·一战成名 (2026)》高清在线观看-电影下载</title>
    <meta name="description" content="杯雪·一战成名 (2026) 剧情：宋时秦桧把持朝堂，操控麾下缇骑四处镇压抗金义军，数月前七里铺命案震惊江湖。" />
  </head><body>
    <h1 class="navbar-brand">香菇影视</h1>
    <p>评分： 0.0分</p>
    <p>导演：刘文普</p>
  </body></html>`
  const meta = extractWebCatalogDetailMeta(html, 'https://example.tv/video/4397.html')
  assert.equal(meta.title, '杯雪·一战成名 (2026)')
  assert.equal(meta.rating, undefined)
  assert.equal(meta.director, '刘文普')
  assert.match(meta.synopsis ?? '', /^宋时秦桧把持朝堂/)
})

test('extracts episode groups from playlist containers and fallback play routes, preserved through sanitize', () => {
  const html = `<!doctype html><html><body>
    <div class="playlist-head"><h4>超清线路</h4></div>
    <ul class="stui-content__playlist">
      <li><a href="/vodplay/100-1-1.html">第01集</a></li>
      <li><a href="/vodplay/100-1-2.html">第02集</a></li>
      <li><a href="/vodplay/100-1-3.html">立即播放</a></li>
    </ul>
    <div class="playlist-head"><h4>备用线路</h4></div>
    <ul class="stui-content__playlist">
      <li><a href="/vodplay/100-2-1.html">第01集</a></li>
      <li><a href="/vodplay/100-2-2.html">第02集</a></li>
    </ul>
    <nav><a href="/vodplay/999-1-1.html">导航忽略</a></nav>
  </body></html>`
  const groups = extractDetailEpisodes(html, 'https://example.tv/voddetail/100.html')
  assert.equal(groups.length, 2)
  assert.equal(groups[0].name, '超清线路')
  assert.deepEqual(groups[0].episodes.map(e => e.title), ['第01集', '第02集'])
  assert.equal(groups[1].name, '备用线路')
  assert.equal(groups[1].episodes.length, 2)

  const sanitized = sanitizeArticleHtml(catalogEpisodesHtml(groups))
  assert.match(sanitized, /data-reader-role="catalog-episodes"/)
  assert.match(sanitized, /data-reader-role="catalog-episode"/)
  assert.match(sanitized, /data-episode-title="第01集"/)

  // Fallback bare play links (e.g. modern React/Next SSR video sites without classic stui classes)
  const bareHtml = `<!doctype html><html><body>
    <div>
      <a href="/vod/play/148644/1/1">1</a>
      <a href="/vod/play/148644/1/2">2</a>
      <a href="/vod/play/148644/1/3">3</a>
    </div>
  </body></html>`
  const bareGroups = extractDetailEpisodes(bareHtml, 'https://example.tv/detail/148644')
  assert.equal(bareGroups.length, 1)
  assert.deepEqual(bareGroups[0].episodes.map(e => e.title), ['1', '2', '3'])
})

test('extractDomCards captures episode/quality badges and real scores while skipping 0.0', () => {
  const html = `<!doctype html><html><body>
    <div class="module-items">
      <div class="module-item">
        <a href="/voddetail/1.html" title="信号2">
          <img src="/posters/1.jpg" alt="信号2" />
          <span class="module-item-note">更新至12集</span>
          <span class="module-item-douban">8.9分</span>
        </a>
        <h3><a href="/voddetail/1.html">信号2</a></h3>
      </div>
      <div class="module-item">
        <a href="/voddetail/2.html" title="夜航船">
          <img src="/posters/2.jpg" alt="夜航船" />
          <span class="pic-text">HD中字</span>
          <span class="vod-score">0.0</span>
        </a>
        <h3><a href="/voddetail/2.html">夜航船</a></h3>
      </div>
    </div>
  </body></html>`

  const items = extractDomCards(html, 'https://cinema.example/')
  assert.equal(items.length, 2)
  assert.equal(items[0].badge, '更新至12集')
  assert.equal(items[0].score, 8.9)
  assert.equal(items[1].badge, 'HD中字')
  assert.equal(items[1].score, undefined)
})

test('watchHistory and searchHistory persist, deduplicate, and clear per source', () => {
  const store = new Map<string, string>()
  const originalStorage = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    },
  })
  try {
    clearCmsWatchHistory('cms-a')
    clearCmsSearchHistory('cms-a')

    recordCmsWatch({
      sourceId: 'cms-a',
      originUrl: 'https://cinema.example/vod/1',
      title: '信号2',
      image: 'https://cinema.example/p/1.jpg',
      episodeUrl: 'https://cinema.example/play/1-1-3',
      episodeTitle: '第03集',
    })
    recordCmsWatch({
      sourceId: 'cms-a',
      originUrl: 'https://cinema.example/vod/2',
      title: '夜航船',
    })
    // Updating existing title moves it back to top and preserves image when omitted
    recordCmsWatch({
      sourceId: 'cms-a',
      originUrl: 'https://cinema.example/vod/1',
      title: '信号2',
      episodeUrl: 'https://cinema.example/play/1-1-4',
      episodeTitle: '第04集',
    })

    const list = listCmsWatchHistory('cms-a')
    assert.equal(list.length, 2)
    assert.equal(list[0].title, '信号2')
    assert.equal(list[0].episodeTitle, '第04集')
    assert.equal(list[0].image, 'https://cinema.example/p/1.jpg')

    const found = getCmsWatchEntry('https://cinema.example/vod/1')
    assert.equal(found?.episodeTitle, '第04集')

    recordCmsSearchQuery('cms-a', '悬疑')
    recordCmsSearchQuery('cms-a', '科幻')
    recordCmsSearchQuery('cms-a', '悬疑')
    assert.deepEqual(listCmsSearchHistory('cms-a'), ['悬疑', '科幻'])

    clearCmsWatchHistory('cms-a')
    clearCmsSearchHistory('cms-a')
    assert.deepEqual(listCmsWatchHistory('cms-a'), [])
    assert.deepEqual(listCmsSearchHistory('cms-a'), [])
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalStorage })
  }
})

test('discovers declared SSR route-manifest search and classifies CSR search shell as dynamic', () => {
  const source: NewsSource = {
    id: 'spa-cinema',
    name: 'SPA Cinema',
    label: 'SPA Cinema',
    url: 'https://spa.example/',
    group: 'custom',
    kind: 'web-catalog',
    enabled: true,
  }
  const homeHtml = `<!doctype html><html><head><title>SPA Cinema</title></head><body>
    <main>
      <div><a href="/vod/detail/101"><img src="/p/101.jpg" alt="信号2" /><h3>信号2</h3></a></div>
      <div><a href="/vod/detail/102"><img src="/p/102.jpg" alt="夜航船" /><h3>夜航船</h3></a></div>
    </main>
    <script>self.__next_f.push([1,"{\\"/vod/play\\":\\"play\\",\\"/vod/search/\\":\\"search\\",\\"/vod/show/\\":\\"show\\"}"])</script>
  </body></html>`

  const homePage = parseCatalogPage(source, { method: 'GET', url: source.url }, homeHtml, source.url)
  assert.equal(homePage.capabilities?.search?.url, 'https://spa.example/vod/search/{query}')
  assert.equal(homePage.capabilities?.search?.method, 'GET')
  assert.equal(homePage.capabilities?.searchEvidence?.confidence, 'corroborated')

  // CSR search result page: huge inline Next.js hydration payload + external scripts, 0 visible text,
  // even when previous profile search is inherited, must classify as 'dynamic' (not 'navigation' or 'unsupported').
  const csrSearchHtml = `<!doctype html><html><head><title>SPA Cinema</title></head><body>
    <script src="/_next/static/chunks/main.js"></script>
    <script>self.__next_f.push([1,"${'x'.repeat(2000)} not found message inside js bundle"])</script>
  </body></html>`
  const searchPage = parseCatalogPage(
    { ...source, catalogProfile: homePage.profile },
    { method: 'GET', url: 'https://spa.example/vod/search/%E4%BF%A1%E5%8F%B7' },
    csrSearchHtml,
    'https://spa.example/vod/search/%E4%BF%A1%E5%8F%B7',
  )
  assert.equal(searchPage.kind, 'dynamic')
})
