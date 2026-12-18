
import { memo, useLayoutEffect, useMemo, type RefObject } from 'react'
import { paintBookTranslation } from './bookTranslationDom'
import type { BookTranslationView } from './useBookTranslation'

const selectors='p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,dt,dd'
export const BookProse=memo(function BookProse({html,section,root,translation,pdf=false,stream=false}:{
  html:string;section:number;root:RefObject<HTMLDivElement|null>;translation:BookTranslationView;pdf?:boolean;stream?:boolean
}){
  const markup=useMemo(()=>({__html:html}),[html])
  const state=translation.section(section)
  const replace=state?.placement==='inline'?state.translations:undefined
  const {mode,language}=translation
  useLayoutEffect(()=>{
    const node=root.current
    if(!node)return
    if(!replace?.some(Boolean)&&!node.querySelector('[data-bk-translation-line]'))return
    const viewport=node.closest<HTMLElement>('.bk-reading-viewport')
    const paged=Boolean(viewport?.classList.contains('bk-pages'))
    const frame=viewport?.getBoundingClientRect()
    const pos=node.getBoundingClientRect()
    // Do not disturb an off-screen virtual row. For the visible one, preserve a source paragraph
    // when the newly arrived translation adds or removes lines above it.
    const marker=frame&&viewport&&pos.bottom>frame.top&&pos.top<=frame.top+24&&(paged?viewport.scrollLeft>1:viewport.scrollTop>1)
      ?Array.from(node.querySelectorAll(selectors)).find(el=>{
        const rect=el.getBoundingClientRect()
        return paged?rect.right>frame.left+20&&rect.left<frame.right:rect.bottom>frame.top+22
      }):undefined
    const before=marker?.getBoundingClientRect()
    paintBookTranslation(node,replace??[],language,mode)
    if(before&&marker&&viewport){
      const after=marker.getBoundingClientRect()
      if(paged){const delta=after.left-before.left;if(Math.abs(delta)>1)viewport.scrollLeft+=delta}
      else {const delta=after.top-before.top;if(Math.abs(delta)>1)viewport.scrollTop+=delta}
    }
  },[html,language,mode,replace,root])
  return <div className={'bk-reading-prose'+(pdf?' bk-pdf-prose':'')} ref={root}
    data-selectable="true" data-ebook-words={stream?'':undefined} dangerouslySetInnerHTML={markup}/>
})
