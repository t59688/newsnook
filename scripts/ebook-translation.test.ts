
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseHTML } from 'linkedom'
import { collectTranslationRuns, paintBookTranslation, sourceText } from '../src/features/ebook/bookTranslationDom'
import { splitBookTranslationText, mergeBookTranslation, describeBookTranslationError } from '../src/features/ebook/bookTranslation'
import { pdfTranslationBlocks } from '../src/features/ebook/formats/pdfReadingText'

const body=(html:string)=>parseHTML('<html><body>'+html+'</body></html>').document.body as unknown as HTMLElement
test('translates independent prose runs with wrap, including text outside child blocks; excludes code, math and UI',()=>{
  const root=body('<div>Opening <em>line</em><p>First<br>line.</p>Tail with <code>secret()</code> text.</div><figure><img alt="PRIVATE"><figcaption>The caption.</figcaption></figure><pre>NO SEND</pre><h2>2026</h2><p>A<span class="bk-pdf-gap"></span>B</p>')
  assert.deepEqual(collectTranslationRuns(root).map(run=>run.text),['Opening line','First line.','Tail with text.','The caption.','A B'])
})
test('translated text stays inert and does not alter selection offsets, anchors, media, links or code',()=>{
  const root=body('<p data-ebook-anchor="a">Hello <em>there</em><br> <a href="#">reference</a> <code>abc</code><img src="blob:sample"></p><p>Second paragraph</p>')
  const original=sourceText(root)
  paintBookTranslation(root,['<img src="x" onerror="doBad()">',''], 'zh-Hans','replace')
  const translation=root.querySelector('[data-bk-translation-line]')
  assert.equal(translation?.textContent,'<img src="x" onerror="doBad()">')
  assert.equal(root.querySelectorAll('img').length,1)
  assert.equal(root.querySelectorAll('br[data-bk-translation-break]').length,1)
  assert.equal(root.querySelector('a [data-bk-translation-source]'),null)
  assert.equal(root.querySelector('code [data-bk-translation-source]'),null)
  assert.equal(root.querySelector('[data-ebook-anchor]')?.getAttribute('data-ebook-anchor'),'a')
  assert.equal(sourceText(root),original)
  paintBookTranslation(root,['你好','下一段'],'zh-Hans','compare')
  assert.equal(root.querySelectorAll('[data-bk-translation-line]').length,2)
  assert.equal(root.querySelectorAll('[data-bk-translation-source]').length,0)
  assert.equal(root.querySelectorAll('br[data-bk-translation-break]').length,0)
  paintBookTranslation(root,[],'zh-Hans','original')
  assert.equal(sourceText(root),original)
  assert.equal(root.querySelector('[data-bk-translation-line]'),null)
})
test('splits by provider-safe size without breaking unicode and only publishes complete runs',()=>{
  const raw=('First paragraph ends here. ').repeat(100)+'😀終局'
  const pieces=splitBookTranslationText(raw,120)
  assert.ok(pieces.length>8)
  assert.ok(pieces.every(x=>x.length<=120&&x.length>0))
  assert.ok(pieces.join(' ').endsWith('😀終局'))
  assert.deepEqual(mergeBookTranslation([2,1], ['甲',undefined,'末']),[undefined,'末'])
  const sparse=Array<string>(3);sparse[0]='甲';sparse[2]='末'
  assert.deepEqual(mergeBookTranslation([2,1], sparse),[undefined,'末'])
  assert.deepEqual(mergeBookTranslation([2,1], ['甲','乙','末']),['甲 乙','末'])
  assert.doesNotMatch(describeBookTranslationError(new Error('HTTP 500: leaked API key x-priv')),/x-priv/)
})
test('PDF original preserves PDF line/column breaks and ignores blank or garbled extraction',()=>{
  const part=(str:string,x:number,y:number,hasEOL=false)=>({str,dir:'ltr',transform:[14,0,0,14,x,y],height:14,width:36,hasEOL})
  assert.deepEqual(pdfTranslationBlocks([part('Column one.',10,300),part('Column two.',260,300,true),part('Next line.',10,273,true)]),['Column one.','Column two.','Next line.'])
  assert.deepEqual(pdfTranslationBlocks([part('�',10,300)]),[])
  assert.deepEqual(pdfTranslationBlocks([]),[])
})
