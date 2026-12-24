import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
const { window } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis,{ window, document:window.document, Node:window.Node, Element:window.Element, HTMLElement:window.HTMLElement })
const { sanitizeLinuxDoCooked }=await import('../src/features/linuxdo/content/sanitize')
const { htmlToMarkdown }=await import('../src/lib/articleMarkdown')
const { prepareArticleMediaHtml }=await import('../src/lib/deferReaderMedia')
const raw=`
<p>视频推荐：</p>
<aside class="onebox whitelistedgeneric">
<header class="source"><a href="https://www.bilibili.com/">哔哩哔哩</a></header>
<article class="onebox-body"><img src="https://example.invalid/cover.png" alt="视频封面" class="thumbnail"><h3><a href="https://www.bilibili.com/video/BVfixture">一部关于光影和城市记忆的纪录片</a></h3><p>这段完整的长摘要仍然在原有 HTML 和导出文件中保留，即使阅读界面仅展示两行。</p></article>
</aside>
<p>项目地址：<a class="inline-onebox" href="https://github.com/example/long-framework">GitHub - example/long-framework: A very long generated search description with all the information</a></p>
<p>版本：<a class="inline-onebox" href="https://github.com/example/long-framework/releases/tag/v1.2.3">Release v1.2.3 · example/long-framework · GitHub</a></p>
<p>这是<a href="https://example.invalid/ordinary">普通的作者超链接，这段文字需要保持原样</a>和其他正文。</p>
<aside class="onebox" data-onebox-src="https://example.invalid/complex"><header class="source">站点</header><article class="onebox-body"><h3><a href="https://example.invalid/complex">复杂卡片</a></h3><p><a href="https://example.invalid/other">另一链接</a></p><ul><li>完整条目</li></ul></article></aside>
<aside class="onebox discourse-topic"><header class="source">LINUX DO</header><article class="onebox-body"><h3><a href="/t/sample/82/7">本地论坛主题</a></h3><p>描述</p></article></aside>
<p><a class="inline-onebox" href="javascript:alert(1)">不安全链接</a></p>`
const cooked=sanitizeLinuxDoCooked(raw)
const root=parseHTML('<div id="fixture">'+cooked+'</div>').document.getElementById('fixture')!
const cards=Array.from(root.querySelectorAll('[data-linuxdo-onebox-layout="compact"]'))
assert.equal(cards.length,2)
const card=cards[0].querySelector('[data-linuxdo-role="onebox-card"]')!
assert.equal(card.getAttribute('href'),'https://www.bilibili.com/video/BVfixture','primary title URL, not publisher homepage')
assert.equal(cards[0].getAttribute('data-linuxdo-href'),card.getAttribute('href'))
assert.equal(card.querySelector('[data-linuxdo-role="onebox-title"]')?.textContent,'一部关于光影和城市记忆的纪录片')
assert.match(card.querySelector('[data-linuxdo-role="onebox-source"]')?.textContent??'',/哔哩哔哩 · bilibili.com/)
assert.match(card.querySelector('[data-linuxdo-role="onebox-description"]')?.textContent??'',/完整的长摘要/)
assert.ok(cards[0].querySelector('[data-linuxdo-role="onebox-thumbnail"] img'))
assert.equal(card.querySelector('img'),null,'deferred image is not inside an interactive anchor')
assert.equal(cards[1].getAttribute('data-linuxdo-role'),'onebox-topic')
assert.equal(cards[1].getAttribute('data-linuxdo-href'),'https://linux.do/t/sample/82/7')
const links=[...root.querySelectorAll('a[data-linuxdo-role="inline-onebox"]')]
assert.equal(links.length,2);assert.equal(links[0].textContent,'GitHub · example/long-framework');assert.match(links[0].getAttribute('title')??'',/very long generated/)
assert.equal(links[1].textContent,'example/long-framework · v1.2.3')
assert.equal(root.querySelector('a[href="https://example.invalid/ordinary"]')?.getAttribute('data-linuxdo-role'),null)
assert.match(root.querySelector('a[href="https://example.invalid/ordinary"]')!.textContent!,/普通的作者超链接/)
assert.equal(root.querySelector('a[href="https://example.invalid/other"]')?.textContent,'另一链接')
assert.match(cooked,/完整条目/);assert.doesNotMatch(cooked,/href="javascript:/)
const md=htmlToMarkdown(cooked,'https://linux.do')
assert.match(md,/\[一部关于光影和城市记忆的纪录片\]\(https:\/\/www.bilibili.com\/video\/BVfixture\)/)
assert.match(md,/完整的长摘要/);assert.match(md,/https:\/\/example.invalid\/cover.png/)
assert.match(md,/A very long generated search description with all the information/)
const deferred=prepareArticleMediaHtml(cooked,{images:'tap',autoLoadAv:true})
const parsed=parseHTML('<div id="fixture">'+deferred+'</div>').document.getElementById('fixture')!
assert.ok(parsed.querySelector('[data-linuxdo-role="onebox-thumbnail"] button.reader-deferred-host'))
assert.equal(parsed.querySelector('[data-linuxdo-role="onebox-card"] button'),null)
const none=prepareArticleMediaHtml(cooked,{images:'none',autoLoadAv:true})
assert.doesNotMatch(none,/<img[^>]*src="https:\/\/example.invalid/)
console.log('PASS: compact cards, correct targets, full export title/description, local links, rich fallback, normal authored links, image-loading policy')
