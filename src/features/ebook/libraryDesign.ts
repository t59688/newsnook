
import { bookPositionLabel, type Annotation, type Book } from './model'

export const coverDesigns = [
  { id:'clay', name:'赤陶' },
  { id:'ivory', name:'月白' },
  { id:'pine', name:'远山' },
  { id:'ochre', name:'赭金' },
  { id:'navy', name:'群青' },
  { id:'ink', name:'松烟' },
] as const
export type CoverDesign=(typeof coverDesigns)[number]['id']
export function coverDesignFor(book:Pick<Book,'id'|'coverDesign'>):CoverDesign{
  if(book.coverDesign&&coverDesigns.some(choice=>choice.id===book.coverDesign))return book.coverDesign
  let hash=2166136261
  for(const char of book.id)hash=Math.imul(hash^(char.codePointAt(0)??0),16777619)
  return coverDesigns[(hash>>>0)%coverDesigns.length].id
}
// Existing PDF bookmarks may still store the old automatic label. Title the
// location from its anchor; only note text is user-authored.
export function annotationDisplayText(mark:Annotation,book:Pick<Book,'format'>):string{
  return book.format==='pdf'&&mark.kind!=='note'?bookPositionLabel(book.format,mark.place.section):mark.label
}
const canonical=(text:string)=>text.normalize('NFKC').trim().toLocaleLowerCase()
export function findLibraryAnnotations(items:readonly Annotation[],books:readonly Book[],filters:{query:string;kind:Annotation['kind']|'all';bookId?:string}){
  const byId=new Map(books.map(book=>[book.id,book]))
  const needle=canonical(filters.query)
  return items.filter(item=>{
    const book=byId.get(item.bookId)
    if(!book||filters.kind!=='all'&&item.kind!==filters.kind||filters.bookId&&item.bookId!==filters.bookId)return false
    return !needle||canonical([book.title,book.author,annotationDisplayText(item,book),item.quote].filter(Boolean).join(' ')).includes(needle)
  }).sort((a,b)=>(b.updatedAt??b.createdAt)-(a.updatedAt??a.createdAt)||a.id.localeCompare(b.id))
}

export const annotationName:Record<Annotation['kind'],string>={bookmark:'书签',note:'笔记',highlight:'划线'}
export function noteMarkdown(items:readonly Annotation[],books:readonly Book[]){
  const byId=new Map(books.map(book=>[book.id,book]))
  const text=items.flatMap(item=>{
    const book=byId.get(item.bookId)
    if(!book)return []
    const mark=annotationName[item.kind]
    const plain=(s:string)=>s.replace(/[\r\n]+/g,' ').replace(/([\[\]#*])/g,'\\$1')
    const where=bookPositionLabel(book.format,item.place.section)
    const header='## '+plain(book.title)+' · '+mark
    return [header+'\n\n'+where+(item.quote?'\n\n'+item.quote.split(/\r?\n/).map(line=>'> '+line).join('\n'):'')+(item.kind==='note'?'\n\n'+item.label:'')]
  })
  return ['# 书房笔记',...text].join('\n\n')
}
