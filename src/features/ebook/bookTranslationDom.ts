
import type { TranslationLanguage } from '../translation/types'

export type BookTranslationMode='original'|'compare'|'replace'
const LINE='data-bk-translation-line'
const SOURCE='data-bk-translation-source'
const BREAK='data-bk-translation-break'
const BLOCK='p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,caption,dt,dd,td,th,div,section,article,aside,main'
const EXCLUDE='code,pre,kbd,samp,rt,rp,script,style,svg,math,button,[hidden],[aria-hidden=true]'
type Run={text:string;owner:Element;nodes:Text[];breaks:Element[];tail:Node}
type Projection={mode:BookTranslationMode;language:TranslationLanguage;lines:Map<number,HTMLElement>}
const projections=new WeakMap<HTMLElement,Projection>()
export const isTranslationLine=(node:Node)=>Boolean((node.nodeType===1?node as Element:node.parentElement)?.closest('['+LINE+']'))

/** Semantic runs retain inline emphasis and have stable indices across highlight edits. */
export function collectTranslationRuns(root:HTMLElement):Run[]{
  const runs:Run[]=[]
  let current:Run|undefined
  const flush=()=>{
    if(!current)return
    current.text=current.text.replace(/\s+/g,' ').trim()
    if(/\p{L}/u.test(current.text))runs.push(current)
    current=undefined
  }
  const iterator=root.ownerDocument.createTreeWalker(root,5) // SHOW_ELEMENT | SHOW_TEXT
  for(let node=iterator.nextNode();node;node=iterator.nextNode()){
    const element=node.nodeType===1?node as Element:node.parentElement!
    if(element.closest('['+LINE+']'))continue
    if(node.nodeType===1){
      if(element.matches(BLOCK)){flush();continue}
      if(current&&element.matches('br,.bk-pdf-gap')&&!element.parentElement?.closest(EXCLUDE)){
        current.text+=' ';current.breaks.push(element)
      }
      continue
    }
    const blocked=element.closest(EXCLUDE)
    if(blocked&&!blocked.hasAttribute(SOURCE))continue
    const text=node as Text
    const owner=element.closest(BLOCK)
    const bounded=owner&&root.contains(owner)?owner:root
    if(current?.owner!==bounded){flush();current={text:'',owner:bounded,nodes:[],breaks:[],tail:node}}
    if(current){current.nodes.push(text);current.text+=text.data;current.tail=node}
  }
  flush()
  return runs
}

export function sourceTextNodes(root:HTMLElement):Text[]{
  const nodes:Text[]=[]
  const walker=root.ownerDocument.createTreeWalker(root,4) // SHOW_TEXT
  for(let node=walker.nextNode();node;node=walker.nextNode())if(!isTranslationLine(node))nodes.push(node as Text)
  return nodes
}

export function sourceText(root:HTMLElement){
  return sourceTextNodes(root).map(node=>node.data).join('')
}

export function paintBookTranslation(root:HTMLElement,translations:readonly (string|undefined)[],language:TranslationLanguage,mode:BookTranslationMode){
  const previous=projections.get(root)
  const active=mode!=='original'&&translations.some(Boolean)
  const compatible=active&&previous?.mode===mode&&previous.language===language&&
    [...previous.lines].every(([index,line])=>Boolean(translations[index])&&root.contains(line))
  const lines=compatible?previous.lines:new Map<number,HTMLElement>()
  if(!compatible){
    root.querySelectorAll('['+LINE+']').forEach(line=>line.remove())
    root.querySelectorAll('['+SOURCE+']').forEach(node=>node.replaceWith(...Array.from(node.childNodes)))
    root.querySelectorAll('['+BREAK+']').forEach(node=>node.removeAttribute(BREAK))
    projections.delete(root)
  }
  if(!active)return
  projections.set(root,{mode,language,lines})
  const doc=root.ownerDocument
  collectTranslationRuns(root).forEach(({owner,nodes,breaks,tail,text},index)=>{
    const value=translations[index]
    if(!value||value===text)return
    const past=lines.get(index)
    if(past){if(past.textContent!==value)past.textContent=value;return}
    const line=doc.createElement('span')
    line.setAttribute(LINE,mode)
    line.setAttribute('lang',language)
    line.setAttribute('dir','auto')
    line.textContent=value
    lines.set(index,line)
    // Text runs before/after nested blocks sit beside their own content rather than at the chapter end.
    while(tail.parentNode&&tail.parentNode!==owner)tail=tail.parentNode
    if(tail.parentNode===owner)owner.insertBefore(line,tail.nextSibling)
    else owner.append(line)
    if(mode==='replace')for(const element of breaks)element.setAttribute(BREAK,'')
    if(mode==='replace')for(const node of nodes){
      const parent=node.parentElement
      // Links keep their labels and focus, even in translation-only mode.
      if(!parent||parent.closest('a'))continue
      const source=doc.createElement('span')
      source.setAttribute(SOURCE,'')
      source.hidden=true
      parent.insertBefore(source,node)
      source.append(node)
    }
  })
}
