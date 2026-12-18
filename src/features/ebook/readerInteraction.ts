import type { ContentsEntry } from './formats/contracts'

/** One current section, even when a book has several outline items on the same physical page. */
export function activeContentsEntry(entries:readonly ContentsEntry[],section:number):number{
  let current=-1
  for(let i=0;i<entries.length;i++){
    const row=entries[i],selected=entries[current]
    if(row.section<=section&&(!selected||row.section>selected.section||
      row.section===selected.section&&(row.level??0)<(selected.level??0)))current=i
  }
  return current
}

export type ReaderPoint = { x:number; y:number }
export type ReaderGesture = 'controls' | 'previous' | 'next' | null

export function readingGesture(from:ReaderPoint,to:ReaderPoint,zone:number,options:{
  canSwipe:boolean;tapTurn:boolean;held:boolean;blocked:boolean;oneHand?:boolean
}):ReaderGesture{
  if(options.blocked)return null
  const dx=to.x-from.x,dy=to.y-from.y
  if(options.canSwipe && Math.abs(dx)>=42 && Math.abs(dx)>Math.abs(dy)*1.5)return dx<0?'next':'previous'
  if(options.held || Math.abs(dx)>9 || Math.abs(dy)>9)return null
  if(zone>=.23 && zone<=.77)return 'controls'
  if(options.tapTurn)return options.oneHand?'next':zone<.5?'previous':'next'
  return null
}
export function boundPdfZoom(level:number){return Math.round(Math.min(4,Math.max(1,level))*100)/100}
