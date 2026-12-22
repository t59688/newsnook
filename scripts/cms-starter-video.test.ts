import assert from 'node:assert/strict'
import test from 'node:test'
import { CMS_STARTERS } from '../src/sources/registry/cmsStarters'
import { cmsOfficialPlaybackUrl, curatedCinemaMore, curatedCinemaNextUrl } from '../src/features/siteCatalog/curatedVideoCatalog'
import { parseCatalogPage } from '../src/features/siteCatalog/service'
import { parseHTML } from 'linkedom'
import { isCatalogContentUrl } from '../src/features/catalogEngine/linkRoles'

const plex = CMS_STARTERS.find(item => item.provider === 'plex')!.source
const mosfilm = CMS_STARTERS.find(item => item.provider === 'mosfilm')!.source
const request = (url: string) => ({ url, method: 'GET' as const })

test('catalog contains only movie and show detail links; removes playback shortcuts, query variants and foreign links', () => {
  const html = [
    '<header><a href="/zh/movie/nav-title">Menu Link</a></header>',
    '<main><a href="/zh/movie/sample-film?context.unit=HC" aria-label="Sample film (1957)"><img src="https://images.plex.tv/film.jpg"></a>',
    '<a href="/zh/watch/movie/sample-film?token=sample">Watch now</a><figure><a href="/zh/movie/sample-film">Duplicate</a><img src="https://images.plex.tv/poster.jpg"></figure>',
    '<a href="/zh/show/a-series">A series</a><a href="https://different.example/zh/movie/no">Foreign</a>',
    '<a href="/zh/discover/trending">Discovery</a></main>',
  ].join('')
  const page = parseCatalogPage(plex, request(plex.url), html)
  assert.equal(page.kind, 'catalog')
  assert.deepEqual(page.articles.map(x => [x.title, x.originUrl, x.contentType]), [
    ['Sample film (1957)', 'https://watch.plex.tv/zh/movie/sample-film', 'video'],
    ['A series', 'https://watch.plex.tv/zh/show/a-series', 'video'],
  ])
  assert.equal(page.articles[0].image, 'https://images.plex.tv/poster.jpg')
  assert.equal(isCatalogContentUrl('https://video.example/file.ogv'), false)
})

test('Mosfilm only exposes Online list cards as playable movie entries', () => {
  const html = '<div class="catalog-list__wrapper"><a class="catalog-list__card" href="/cinema/films/cranes/"><div class="card-shiny__cover"><img data-src="/upload/poster.jpg"></div><div class="card-shiny__title">Летят журавли</div></a><a href="/cinema/news/nope">News</a></div>'
  const page = parseCatalogPage(mosfilm, request(mosfilm.url), html)
  assert.deepEqual(page.articles.map(x => [x.title, x.image, x.contentType]), [
    ['Летят журавли', 'https://www.mosfilm.ru/upload/poster.jpg', 'video'],
  ])
  assert.deepEqual(parseCatalogPage(mosfilm, request(mosfilm.url), html, 'https://www.mosfilm.ru/cinema/films/').articles, [])
})

test('playback navigates to canonical public publisher detail, never foreign, credentials or a protected endpoint', () => {
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://watch.plex.tv/zh/movie/sample?tracking=x'), 'https://watch.plex.tv/zh/movie/sample')
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://watch.plex.tv/zh/show/sample'), 'https://watch.plex.tv/zh/show/sample')
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://watch.plex.tv/zh/watch/movie/sample'), undefined)
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://watch.plex.tv/api/file.m3u8'), undefined)
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://a:b@watch.plex.tv/zh/movie/sample'), undefined)
  assert.equal(cmsOfficialPlaybackUrl(plex.id, 'https://somewhere.test/zh/movie/sample'), undefined)
  assert.equal(cmsOfficialPlaybackUrl('user-site', 'https://watch.plex.tv/zh/movie/sample'), undefined)
})

test('pagination retains the publisher Online filter and same catalog boundary', () => {
  assert.equal(curatedCinemaNextUrl('mosfilm', mosfilm.url, '?tags=online&PAGEN_1=2'), mosfilm.url + '&PAGEN_1=2')
  assert.equal(curatedCinemaNextUrl('mosfilm', mosfilm.url, '?PAGEN_1=2'), undefined)
  const observed = parseHTML('<a class="catalog-list__card">Film</a><button class="filters-wrapper-2__btn-more">Показать еще</button>').document
  assert.equal(curatedCinemaMore('mosfilm', observed, mosfilm.url), mosfilm.url + '&PAGEN_1=2')
  observed.querySelector('button')?.setAttribute('disabled', '')
  assert.equal(curatedCinemaMore('mosfilm', observed, mosfilm.url), undefined)
  assert.equal(curatedCinemaNextUrl('plex', plex.url, '/zh/on-demand/category/action'), 'https://watch.plex.tv/zh/on-demand/category/action')
  assert.equal(curatedCinemaNextUrl('plex', plex.url, '/zh/discover/trending'), undefined)
})
