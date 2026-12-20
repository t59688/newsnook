import assert from 'node:assert/strict'
import { firstImageIn } from '../src/lib/articlePreview'

// Synchronous cached cover contract, including LinkeDOM's inert template
// contents, case-preserving attributes, URL policy and first eligible image.
const fixtures: Array<[string, Array<string | null>]> = [
  ["<img src=\"/ok.png\">", ["https://demo.test/ok.png", "https://demo.test/ok.png", "https://demo.test/ok.png"]],
  ["<IMG SRC=\"/case.png\" src=\"/real.png\">", ["https://demo.test/real.png", "https://demo.test/real.png", "https://demo.test/real.png"]],
  ["<img src=\"/a\" src=\"/b\">", ["https://demo.test/a", null, "https://demo.test/a"]],
  ["<img src=\"javascript:0\"><img src=\"/valid\">", ["https://demo.test/valid", "https://demo.test/valid", "https://demo.test/valid"]],
  ["<template><img src=\"/no\"></template><img src=\"/yes\">", ["https://demo.test/yes", "https://demo.test/yes", "https://demo.test/yes"]],
  ["<template><template><img src=\"/no\"></template></template><img src=\"/yes\">", ["https://demo.test/yes", "https://demo.test/yes", "https://demo.test/yes"]],
  ["<svg><template><img src=\"/no\"></template><img src=\"/svg\"></svg>", ["https://demo.test/svg", "https://demo.test/svg", "https://demo.test/svg"]],
  ["<svg><image href=\"/no\"/></svg>", [null, null, null]],
  ["<svg><foreignObject><IMG src=\"/yes\"></foreignObject></svg>", ["https://demo.test/yes", "https://demo.test/yes", "https://demo.test/yes"]],
  ["<!-- <img src=\"/no\"> --><textarea><img src=\"/bad\"></textarea><img src=\"/ok\">", ["https://demo.test/ok", "https://demo.test/ok", null]],
  ["<script>\"<img src=/bad>\"</script><style>z{q:\"<img src=/bad>\"}</style><img src=/ok>", ["https://demo.test/ok", "https://demo.test/ok", null]],
  ["<template/><img src=/no>", [null, null, null]],
  ["<noscript><img src=/ns></noscript>", ["https://demo.test/ns", "https://demo.test/ns", "https://demo.test/ns"]],
  ["<iframe><img src=/iframe></iframe>", ["https://demo.test/iframe", "https://demo.test/iframe", "https://demo.test/iframe"]],
  ["<img src=\"/x?a=1&amp;b=2\">", ["https://demo.test/x?a=1&b=2", "https://demo.test/x?a=1&b=2", "https://demo.test/x?a=1&b=2"]],
  ["<img src=/a><img src=\"/partial", ["https://demo.test/a", null, "https://demo.test/a"]],
  ["<img src=\"/partial", [null, null, null]],
  ["<img src=\"\">", [null, null, null]],
  ["<IMG sRc=/a>", [null, null, null]],
  ["<img srcset=\"/a 2x,/b 3x\">", ["https://demo.test/a", "https://demo.test/b", "https://demo.test/a"]],
  ["<img data-reader-role=\"badge\" src=\"/badge\"><img width=12 src=\"/tiny\"><img alt=VIP src=\"/vip\"><img src=/ok>", ["https://demo.test/ok", "https://demo.test/ok", null]],
  ["<img src=\"data:image/png,xxx\"><img src=\"https://demo.test/api/image?url=https%3A%2F%2Fu.test%2Fi.png\">", ["https://u.test/i.png", "https://u.test/i.png", "https://u.test/i.png"]],
  ["<img data-advance=\"broken\"><img src=/ok>", ["https://demo.test/ok", "https://demo.test/ok", null]],
  ["<img __proto__=x constructor=q src=/ok>", ["https://demo.test/ok", "https://demo.test/ok", null]]
]
const base = 'https://demo.test'
const excluded = [undefined, base + '/a', base + '/ok']
for (const [html, expected] of fixtures) {
  excluded.forEach((url, i) => assert.equal(firstImageIn(html, base, url) ?? null, expected[i], html))
}
console.log('cover-token-contract: ' + fixtures.length * excluded.length + ' cases passed')
