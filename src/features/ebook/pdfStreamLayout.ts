import type { ReadingPlace } from './model'

const pdfGap=14
export function pdfOffsets(count:number,estimate:number,heights:ReadonlyMap<number,number>){
  const tops=new Float64Array(count+1)
  for(let i=0;i<count;i++)tops[i+1]=tops[i]+(heights.get(i)??estimate)+pdfGap
  return tops
}
export function pdfAt(tops:Float64Array,y:number):number{
  let lo=0,hi=tops.length-1
  while(hi-lo>1){
    const mid=(lo+hi)>>>1
    if(y<tops[mid])hi=mid
    else lo=mid
  }
  return lo
}
export function pdfPlace(tops:Float64Array,top:number,windowHeight:number):ReadingPlace{
  // If the remaining slice is short and the last page cannot reach the top, choose the page under the reading line.
  const marker=Math.max(0,top)+Math.min(64,Math.max(0,windowHeight*.11))
  const section=pdfAt(tops,marker)
  return {section,fraction:Math.max(0,Math.min(1,(top-tops[section])/(tops[section+1]-tops[section]||1)))}
}
export function pdfTop(tops:Float64Array,place:ReadingPlace){
  const section=Math.min(tops.length-2,Math.max(0,place.section))
  return tops[section]+(tops[section+1]-tops[section])*Math.max(0,Math.min(1,place.fraction))
}
export function pdfWindow(tops:Float64Array,top:number,height:number){
  const topPage=pdfAt(tops,top),lastPage=pdfAt(tops,top+height)
  const start=Math.max(0,topPage-1),end=Math.min(tops.length-1,Math.max(topPage+3,Math.min(lastPage+2,start+8)))
  return Array.from({length:Math.max(0,end-start)},(_,i)=>i+start)
}
