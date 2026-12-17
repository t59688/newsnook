
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isBergamotTranslationAvailable, isLocalTranslationAvailable } from '../translation/native'
import { isLocalTranslationProviderId, type TranslationLanguage, type TranslationPrefs } from '../translation/types'
import { describeBookTranslationError, mergeBookTranslation, splitBookTranslationText } from './bookTranslation'
import { collectTranslationRuns, type BookTranslationMode } from './bookTranslationDom'
import type { BookSession } from './formats/contracts'
import type { ReaderPreference } from './model'

type SectionTranslation={
  section:number; placement:'inline'|'sheet'; status:'loading'|'ready'|'empty'|'error'
  translations:(string|undefined)[]; completed:number; total:number; error?:string
}
export type BookTranslationView={
  mode:BookTranslationMode; language:TranslationLanguage; section:(index:number)=>SectionTranslation|undefined
}
const maxCachedSections=8
const maxCachedCharacters=192_000
const maxProviderItems=12

function chapterBlocks(html:string){
  const template=document.createElement('template')
  template.innerHTML=html
  const content=document.createElement('div')
  content.append(template.content)
  return collectTranslationRuns(content).map(run=>run.text)
}

async function readBlocks(session:BookSession,index:number,pdfMode:ReaderPreference['pdfMode']){
  if(session.pdfTranslationText){
    if(pdfMode==='auto'){
      const page=await session.pdfReadingPage?.(index)
      if(page?.mode==='text')return {placement:'inline' as const,blocks:chapterBlocks(page.html)}
      if(page?.mode==='original'&&page.reason!=='layout')return {placement:'sheet' as const,blocks:[]}
    }
    return {placement:'sheet' as const,blocks:await session.pdfTranslationText(index)}
  }
  const chapter=await session.chapter(index)
  try{return {placement:'inline' as const,blocks:chapterBlocks(chapter.html)}}
  finally{chapter.dispose?.()}
}

export function useBookTranslation(prefs:TranslationPrefs,session:BookSession|null,index:number,pdfMode:ReaderPreference['pdfMode']){
  const [chosen,setChosen]=useState<TranslationLanguage>()
  const language=chosen??prefs.targetLanguage
  const authority=useMemo(()=>({prefs,language,session}),[prefs,language,session])
  const identity=useMemo(()=>({authority,pdfMode}),[authority,pdfMode])
  const scope=useRef<{identity:typeof identity;cache:Map<number,SectionTranslation>}|null>(null)
  const [authorized,setAuthorized]=useState<{authority:typeof authority;mode:BookTranslationMode}>()
  const [attempt,setAttempt]=useState(0)
  const [rendered,setRendered]=useState<{identity:typeof identity;values:Map<number,SectionTranslation>}>()
  const remote=!isLocalTranslationProviderId(prefs.provider)
  const unavailable=prefs.provider==='mlkit'?!isLocalTranslationAvailable():prefs.provider==='bergamot'?!isBergamotTranslationAvailable():false
  const permitted=authorized?.authority===authority
  const mode=permitted?authorized.mode:'original'
  const active=mode!=='original'&&!unavailable
  const setMode=useCallback((next:BookTranslationMode)=>{
    setAuthorized(current=>next==='original'&&current?.authority!==authority?undefined:{authority,mode:next})
  },[authority])

  useEffect(()=>{
    if(!session||!active)return
    const current=scope.current?.identity===identity?scope.current:{identity,cache:new Map<number,SectionTranslation>()}
    scope.current=current
    const cache=current.cache
    const prior=cache.get(index)
    const publish=(value:SectionTranslation)=>{
      cache.delete(index)
      cache.set(index,value)
      let size=0
      for(const entry of cache.values())for(const text of entry.translations)size+=text?.length??0
      while(cache.size>1&&(cache.size>maxCachedSections||size>maxCachedCharacters)){
        const oldest=cache.keys().next().value!
        for(const text of cache.get(oldest)!.translations)size-=text?.length??0
        cache.delete(oldest)
      }
      setRendered({identity,values:new Map(cache)})
    }
    if(prior&&(prior.status==='ready'||prior.status==='empty')){
      publish(prior)
      return
    }
    const controller=new AbortController()
    const {signal}=controller
    const timer=setTimeout(()=>{
      void (async()=>{
        let value:SectionTranslation={section:index,placement:prior?.placement??'inline',status:'loading',translations:prior?.translations??[],completed:prior?.completed??0,total:prior?.total??0}
        publish(value)
        try{
          const {blocks,placement}=await readBlocks(session,index,pdfMode)
          signal.throwIfAborted()
          value={...value,placement,total:blocks.length}
          if(!blocks.length){publish({...value,completed:0,status:'empty'});return}
          // Delay loading the engine until the reader asked for it and the section contains text.
          const {createTranslationService}=await import('../translation/service')
          signal.throwIfAborted()
          const service=createTranslationService(prefs)
          const split=blocks.map(block=>splitBookTranslationText(block))
          const count=split.reduce((sum,parts)=>sum+parts.length,0)
          const results:(string|undefined)[]=Array(count).fill(undefined)
          const sample=blocks.slice(0,10).join(' ').slice(0,1800)
          let offset=0
          const needed:{index:number;text:string}[]=[]
          split.forEach((parts,i)=>{
            // A fully translated block survives retry. Keep it by index; only unfinished runs are submitted again.
            if(value.translations[i]){
              offset+=parts.length
            }else parts.forEach(text=>needed.push({index:offset++,text}))
          })
          const retained=value.translations
          const update=()=>{
            const generated=mergeBookTranslation(split.map(parts=>parts.length),results,language)
            const translations=blocks.map((_,i)=>retained[i]??generated[i])
            value={...value,translations,completed:translations.filter(Boolean).length}
            publish(value)
          }
          for(let start=0;start<needed.length;start+=maxProviderItems){
            signal.throwIfAborted()
            const batch=needed.slice(start,start+maxProviderItems)
            const accept=(translated:string[],from:number)=>{
              if(signal.aborted)return
              translated.forEach((text,i)=>{const slot=batch[from+i];if(slot&&text.trim())results[slot.index]=text.trim()})
            }
            const result=await service.translateReadingBlocks(batch.map(item=>item.text),{...prefs,targetLanguage:language},{
              signal,onBatch:(items,from)=>{accept(items,from);if(!signal.aborted)update()},
            },sample)
            accept(result,0)
            update()
          }
          signal.throwIfAborted()
          publish({...value,status:value.completed===value.total?'ready':'error',error:value.completed===value.total?undefined:describeBookTranslationError(null)})
        }catch(error){
          if(!signal.aborted)publish({...value,status:'error',error:describeBookTranslationError(error)})
        }
      })()
    },190)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[active,identity,index,language,pdfMode,prefs,session,attempt])

  const visible=permitted&&rendered?.identity===identity?rendered.values:undefined
  const view=useMemo<BookTranslationView>(()=>({mode,language,section:index=>visible?.get(index)}),[mode,language,visible])
  return {view,current:view.section(index),remote,permitted,unavailable,setMode,setLanguage:setChosen,retry:()=>setAttempt(n=>n+1)}
}
