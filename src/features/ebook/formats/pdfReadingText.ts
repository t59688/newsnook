export type PdfFragment = {
  str: string; dir: string; transform: readonly number[]; width: number; height: number; hasEOL: boolean
}
export type PdfReadingPage = { mode: 'text'; html: string } | { mode: 'original'; reason: 'scan' | 'layout' | 'blank' }
type Line = { items: PdfFragment[]; top: number; left: number; right: number; size: number }
const escape = (value: string) => value.replace(/[&<>]/g, char => char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;')
const isHan = (value: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value)

/** Preserve line/column boundaries for a non-destructive translation of a fixed PDF page. */
export function pdfTranslationBlocks(items:readonly PdfFragment[]):string[]{
  const blocks:string[]=[]
  let line='', previous:PdfFragment|undefined
  const flush=()=>{
    const value=line.replace(/\s+/g,' ').trim()
    if (/\p{L}/u.test(value)&&!/[\uFFFD\uE000-\uF8FF]/.test(value))blocks.push(value)
    line='';previous=undefined
  }
  for(const item of items){
    if(previous){
      const [, , , ,x,y]=item.transform
      const [, , , ,px,py]=previous.transform
      const gap=x-px-Math.abs(previous.width), size=Math.max(1,previous.height,item.height)
      if(Math.abs(y-py)>size*.24||gap>size*1.65||item.dir==='ltr'&&x<px-size*.45)flush()
      else if(gap>size*.23&&!/\s$/.test(line)&&!/^\s/.test(item.str)&&!isHan(line.slice(-1)+item.str.slice(0,1)))line+=' '
    }
    line+=item.str
    if(item.hasEOL)flush()
    else if(item.str.trim())previous=item
  }
  flush()
  return blocks
}

/** Only turn simple, single-column display text into prose. Never drop graphics or reorder the PDF stream. */
export function analyzePdfText(items: PdfFragment[], preserveLayout: boolean): PdfReadingPage {
  const original = { mode: 'original', reason: 'layout' } as const
  const raw = items.map(item => item.str).join('')
  if (!raw.trim()) return { mode: 'original', reason: 'scan' }
  if (preserveLayout || items.length > 4500 || raw.length > 36000 || /[\uFFFD\uE000-\uF8FF]/.test(raw)) return original
  const lines: Line[] = []
  let line: Line | undefined
  for (const item of items) {
    if (!item.str.trim()) {
      if (item.str) (line ?? lines.at(-1))?.items.push(item)
      if (item.hasEOL) line = undefined
      continue
    }
    const [a,b,c,d,x,y] = item.transform
    const size = Math.max(1, Math.abs(d), item.height)
    if (![a,b,c,d,x,y,size,item.width].every(Number.isFinite) || Math.abs(b)>.5 || Math.abs(c)>.5 || d<=0 || a<=0 || item.dir==='ttb') return original
    if (!line || Math.abs(y-line.top)>Math.max(1.8,size*.22)) {
      const previous=lines.at(-1)
      // A reset upwards, or a large gap on the same baseline, signals columns or tables.
      if (previous && (y>previous.top+2 || Math.abs(y-previous.top)<=1.8)) return original
      line={items:[],top:y,left:x,right:x,size}
      lines.push(line)
    } else if (item.dir!=='rtl' && (x-line.right>Math.max(22,size*2.3) || x<line.left-size*.4)) return original
    line.items.push(item);line.right=Math.max(line.right,x+Math.abs(item.width))
    if (item.hasEOL) line=undefined
  }
  if (!lines.length) return original
  // Match original PDF text-layer offsets exactly, including whitespace-only items.
  if (lines.flatMap(l=>l.items).map(i=>i.str).join('')!==raw) return original
  const sizes=lines.map(l=>l.size).sort((a,b)=>a-b), body=sizes[Math.floor(sizes.length/2)]
  const paragraphs:string[]=[]
  let parts:string[]=[]
  function flush(){if(parts.length){paragraphs.push('<p dir="auto">'+parts.join('')+'</p>');parts=[]}}
  for(let n=0;n<lines.length;n++){
    const l=lines[n], previous=lines[n-1]
    const words=l.items.map(item=>item.str).join('')
    const tail=previous?.items.at(-1)?.str??''
    if (previous && (previous.top-l.top>Math.max(previous.size,l.size)*1.75 ||
      Math.abs(previous.size-l.size)>body*.28 || l.left-previous.left>body*.65)) flush()
    if (parts.length && !/\s$/.test(tail) && !/^\s/.test(words) && !isHan(tail.slice(-1)) && !isHan(words[0]??'')) {
      parts.push('<span class="bk-pdf-gap" aria-hidden="true"></span>')
    }
    if(l.size>body*1.27 && words.trim().length<144 && !parts.length){
      paragraphs.push('<h2 dir="auto">'+escape(words)+'</h2>')
    }else parts.push(escape(words))
  }
  flush()
  return {mode:'text',html:paragraphs.join('')}
}
