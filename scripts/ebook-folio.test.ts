
import assert from 'node:assert/strict'
import test from 'node:test'
import { annotationDisplayText, coverDesigns, coverDesignFor, findLibraryAnnotations, noteMarkdown } from '../src/features/ebook/libraryDesign'
import type { Annotation, Book } from '../src/features/ebook/model'

const makeBook=(id:string,title:string):Book=>({id,title,name:title+'.epub',size:8,importedAt:1,format:'epub',progress:34,place:{section:0,fraction:0}})
test('fallback design is stable across renaming and supports a valid override',()=>{
  const sample=makeBook('d857b582e41','Invisible Cities')
  assert.equal(coverDesignFor(sample),coverDesignFor({...sample,title:'看不见的城市'}))
  assert.equal(coverDesignFor({...sample,coverDesign:'ink'}),'ink')
  assert.ok(new Set(['a','b','c','d','e','f','g','h','i'].map(id=>coverDesignFor(makeBook(id,id)))).size>=4)
  assert.ok(coverDesigns.every(item=>item.id&&item.name))
})
test('notes can be searched by excerpt, draft or book and do not borrow another book identity',()=>{
  const books=[makeBook('a','看不见的城市'),makeBook('b','书信')]
  const rows:Annotation[]=[
    {id:'n',bookId:'a',createdAt:10,kind:'note',label:'城市由记忆组成',quote:'冬夜的火车驶过桥',place:{section:2,fraction:0,textOffset:9}},
    {id:'h',bookId:'b',createdAt:20,kind:'highlight',label:'摘录',quote:'灯火',place:{section:0,fraction:1}},
    {id:'b',bookId:'a',createdAt:18,kind:'bookmark',label:'章节一',place:{section:0,fraction:0}},
  ]
  const a=()=>findLibraryAnnotations(rows,books,{query:'',kind:'all'})
  assert.deepEqual(a().map(row=>row.id),['h','b','n'])
  assert.deepEqual(findLibraryAnnotations(rows,books,{query:'城市',kind:'note'}).map(r=>r.id),['n'])
  assert.deepEqual(findLibraryAnnotations(rows,books,{query:'火车',kind:'all'}).map(r=>r.id),['n'])
  assert.deepEqual(findLibraryAnnotations(rows,books,{query:'城市',kind:'highlight'}),[])
  assert.match(noteMarkdown(a(),books),/冬夜的火车/)
  assert.match(noteMarkdown(a(),books),/看不见的城市/)
})
test('legacy PDF auto-labels are displayed and searched by actual page order; authored notes are unchanged',()=>{
  const pdf={...makeBook('p','有混合页签的 PDF'),format:'pdf'} as const
  const bookmark:Annotation={id:'p3',bookId:'p',kind:'bookmark',label:'第 C 页',createdAt:18,place:{section:2,fraction:0}}
  const note:Annotation={...bookmark,id:'p3n',kind:'note',label:'手记：原书的第 C 页'}
  assert.equal(annotationDisplayText(bookmark,pdf),'第 3 页')
  assert.equal(annotationDisplayText(note,pdf),note.label)
  assert.deepEqual(findLibraryAnnotations([bookmark,note],[pdf],{query:'第 C 页',kind:'all'}).map(mark=>mark.id),[note.id])
  assert.deepEqual(findLibraryAnnotations([bookmark,note],[pdf],{query:'第 3 页',kind:'all'}).map(mark=>mark.id),[bookmark.id])
  assert.match(noteMarkdown([bookmark],[pdf]),/第 3 页/)
  assert.doesNotMatch(noteMarkdown([bookmark],[pdf]),/第 C 页/)
})
