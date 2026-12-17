export type TextAnchor={from:number;to:number;quote:string}
export function capturedSelection(root:HTMLElement):TextAnchor|null {
  const selection=window.getSelection()
  if(!selection || selection.isCollapsed || selection.rangeCount!==1)return null
  const range=selection.getRangeAt(0)
  if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return null
  const prefix=document.createRange()
  prefix.selectNodeContents(root);prefix.setEnd(range.startContainer,range.startOffset)
  const quote=range.toString(), from=prefix.toString().length
  return quote.trim()&&quote.length<=650?{from,to:from+quote.length,quote}:null
}

function textNodes(root:HTMLElement):Text[] {
  const nodes:Text[]=[]
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  for(let node=walker.nextNode();node;node=walker.nextNode())nodes.push(node as Text)
  return nodes
}

export function locateTextOffset(root:HTMLElement,offset:number):DOMRect|undefined {
  let place=Math.max(0,offset)
  for(const child of textNodes(root)){
    if(place<child.length){
      const range=document.createRange()
      range.setStart(child,place);range.setEnd(child,place+1)
      return range.getBoundingClientRect()
    }
    place-=child.length
  }
}

export function drawBookHighlights(root:HTMLElement, marks:{from?:number;to?:number;color?:string}[]){
  const drawn=Array.from(root.querySelectorAll('mark[data-ebook-mark]'))
  for(const mark of drawn)mark.replaceWith(...Array.from(mark.childNodes))
  if(drawn.length)root.normalize()
  const highlights=marks.filter((m):m is {from:number;to:number;color?:string}=>
    typeof m.from==='number'&&typeof m.to==='number'&&m.from>=0&&m.to>m.from)
  if(!highlights.length)return
  let base=0
  for(const text of textNodes(root)){
    const value=text.data, n=value.length
    const selected=highlights.filter(r=>r.to>base&&r.from<base+n)
    if(selected.length){
      const cuts=Array.from(new Set([0,n,...selected.flatMap(r=>[Math.max(0,r.from-base),Math.min(n,r.to-base)])])).sort((a,b)=>a-b)
      const fragment=document.createDocumentFragment()
      for(let i=1;i<cuts.length;i++){
        const start=cuts[i-1], end=cuts[i], matched=selected.find(r=>r.from<=start+base&&r.to>=end+base)
        if(matched){
          const mark=document.createElement('mark');mark.dataset.ebookMark=matched.color||'amber'
          mark.textContent=value.slice(start,end);fragment.append(mark)
        }else fragment.append(value.slice(start,end))
      }
      text.replaceWith(fragment)
    }
    base+=n
  }
}
