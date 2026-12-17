export type ReaderPoint = { x:number; y:number }
export type ReaderGesture = 'controls' | 'previous' | 'next' | null

export function readingGesture(from:ReaderPoint,to:ReaderPoint,zone:number,options:{
  canSwipe:boolean;tapTurn:boolean;held:boolean;blocked:boolean
}):ReaderGesture{
  if(options.blocked)return null
  const dx=to.x-from.x,dy=to.y-from.y
  if(options.canSwipe && Math.abs(dx)>=42 && Math.abs(dx)>Math.abs(dy)*1.5)return dx<0?'next':'previous'
  if(options.held || Math.abs(dx)>9 || Math.abs(dy)>9)return null
  if(zone>=.23 && zone<=.77)return 'controls'
  if(options.tapTurn)return zone<.5?'previous':'next'
  return null
}
export function boundPdfZoom(level:number){return Math.round(Math.min(4,Math.max(1,level))*100)/100}
