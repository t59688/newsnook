import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { extractWithReadability } from '../src/lib/resolveBody/extractors'
import { DEFAULT_PREFERENCES, normalizePreferences, setArticleImageMode } from '../src/sources/preferences'
import { resolveArticleImageLoading } from '../src/lib/articleImagePolicy'
import { prepareArticleMediaHtml } from '../src/lib/deferReaderMedia'

assert.equal(DEFAULT_PREFERENCES.articleImageMode, 'always')
assert.equal(normalizePreferences({wifiOnlyAutoLoadMedia: true}).articleImageMode, 'wifi')
assert.equal(normalizePreferences({wifiOnlyAutoLoadMedia: false}).articleImageMode, 'always')
assert.equal(normalizePreferences({wifiOnlyAutoLoadMedia: true, articleImageMode: 'always'}).articleImageMode, 'always')
assert.equal(normalizePreferences({wifiOnlyAutoLoadMedia: true, articleImageMode: 'bogus'}).articleImageMode, 'wifi')
assert.equal(normalizePreferences({wifiOnlyAutoLoadMedia: true, articleImageMode: 'never'}).wifiOnlyAutoLoadMedia, true)
assert.equal(setArticleImageMode(DEFAULT_PREFERENCES, 'always'), DEFAULT_PREFERENCES)
assert.equal(setArticleImageMode(DEFAULT_PREFERENCES, 'never').articleImageMode, 'never')
assert.equal(setArticleImageMode({...DEFAULT_PREFERENCES, wifiOnlyAutoLoadMedia: true}, 'always').wifiOnlyAutoLoadMedia, true)

for (const connection of ['wifi', 'cellular', 'none', null]) {
  assert.equal(resolveArticleImageLoading('always', connection), 'auto')
  assert.equal(resolveArticleImageLoading('wifi', connection), connection === 'wifi' ? 'auto' : 'tap')
  assert.equal(resolveArticleImageLoading('never', connection), 'none')
}

const html = [
  '<p>Keep the reported facts.</p>',
  '<figure><picture><source srcset="https://cdn.fixture.test/wide.webp 2x"><img src="https://cdn.fixture.test/main.jpg" srcset="https://cdn.fixture.test/main-large.jpg 2x" alt="A map"></picture><figcaption>Source: the publisher</figcaption></figure>',
  '<img data-reader-role="related-image" src="https://cdn.fixture.test/related.jpg">',
  '<img data-reader-role="badge" src="https://cdn.fixture.test/badge.jpg">',
  '<img src="data:image/svg+xml,test">',
  '<img srcset="https://cdn.fixture.test/srcset-only.jpg 1x, https://cdn.fixture.test/srcset-large.jpg 2x" alt="Responsive image">',
  '<div style="background-image:url(https://cdn.fixture.test/background.jpg)">Visible words</div>',
  '<svg><image href="https://cdn.fixture.test/svg.jpg"/><use xlink:href="https://cdn.fixture.test/site.svg#logo"/><text>Math</text></svg>',
  '<video controls poster="https://cdn.fixture.test/poster.jpg" src="https://media.fixture.test/video.mp4"></video>',
  '<audio controls src="https://media.fixture.test/audio.mp3"></audio>',
].join('')
const parse = (input: string) => parseHTML('<html><body>' + input + '</body></html>').document

const disabled = parse(prepareArticleMediaHtml(html, {images:'none', autoLoadAv:true, unlockedUrls:new Set(['https://cdn.fixture.test/main.jpg'])}))
assert.equal(disabled.querySelector('img, picture, [poster], image, use, [style*="url"]'), null)
assert.match(disabled.body.textContent || '', /Keep the reported facts/)
assert.match(disabled.body.textContent || '', /A map/)
assert.match(disabled.body.textContent || '', /Source: the publisher/)
assert.equal(disabled.querySelector('video')?.getAttribute('src'), 'https://media.fixture.test/video.mp4')
assert.equal(disabled.querySelector('audio')?.getAttribute('src'), 'https://media.fixture.test/audio.mp3')
assert.ok(!disabled.querySelector('[data-reader-deferred]'), 'never does not provide an accidental tap-to-load image')
assert.match(prepareArticleMediaHtml(html, {images:'auto', autoLoadAv:true}), /main-large\.jpg/, 'render-only suppression never mutates cache HTML')

const tap = parse(prepareArticleMediaHtml(html, {images:'tap', autoLoadAv:true}))
assert.equal(tap.querySelectorAll('[data-reader-deferred]').length, 4)
assert.equal(tap.querySelector('picture source[srcset], img[srcset], img[src^="https:"]'), null)
assert.ok(tap.querySelector('img[src^="data:"]'))
assert.equal(tap.querySelector('video')?.getAttribute('src'), 'https://media.fixture.test/video.mp4')

const mixed = parse(prepareArticleMediaHtml(html, {
  images:'auto', autoLoadAv:false, requiresNativeImage: url => url.includes('/main.jpg'),
}))
assert.equal(mixed.querySelectorAll('[data-reader-deferred]').length, 1)
assert.equal(mixed.querySelector('picture source[srcset]'), null, 'tunneled images must not connect through responsive sources')
assert.ok(mixed.querySelector('img[src$="related.jpg"]'), 'allowed direct images keep normal lazy loading')
assert.equal(mixed.querySelector('video')?.getAttribute('src'), null, 'video policy remains independent')



const publisherUrl = 'https://publisher.fixture.test/news/section/story'
const appLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
Object.defineProperty(globalThis, 'location', { configurable:true, value: new URL('https://localhost/') })
try {
  const article = '<p>' + 'Keep the article text in the application reader. '.repeat(9) + '</p>'
  const fromPublisher = async (base = '') => extractWithReadability(
    '<!doctype html><html><head><title>Relative media</title>' + base +
    '</head><body><article>' + article +
    '<figure><picture><source srcset="/photos/large.webp 2x">' +
    '<img src="../photos/hero.jpg" alt="Lead image"></picture><figcaption>Caption</figcaption></figure>' +
    article + '</article></body></html>',
    publisherUrl,
  )
  const defaultBase = await fromPublisher()
  assert.equal(
    parse(defaultBase.contentHtml).querySelector('img')?.getAttribute('src'),
    '/api/image?url=https%3A%2F%2Fpublisher.fixture.test%2Fnews%2Fphotos%2Fhero.jpg',
    'the detached extractor must not resolve publisher images against the application origin',
  )
  assert.equal(
    parse(defaultBase.contentHtml).querySelector('picture source')?.getAttribute('srcset'),
    'https://publisher.fixture.test/photos/large.webp 2x',
  )
  const explicitBase = await fromPublisher('<base href="/assets/group/">')
  assert.equal(
    parse(explicitBase.contentHtml).querySelector('img')?.getAttribute('src'),
    '/api/image?url=https%3A%2F%2Fpublisher.fixture.test%2Fassets%2Fphotos%2Fhero.jpg',
    'use a valid publisher base for relative URLs',
  )
} finally {
  if (appLocation) Object.defineProperty(globalThis, 'location', appLocation)
  else Reflect.deleteProperty(globalThis, 'location')
}
console.log('Article image policy: migration, device-local modes, request-free HTML, responsive pictures, proxy staging, publisher-relative URLs and independent media passed')
