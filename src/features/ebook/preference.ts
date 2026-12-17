import { useState } from 'react'
import { makePreference, type ReaderPreference } from './model'

const key='newsnook:ebook:preference:v1'
function currentPreference(){
  try{return makePreference(JSON.parse(localStorage.getItem(key)||'{}'))}
  catch{return makePreference({})}
}
export const markTheme=(prefs:ReaderPreference,app:'light'|'dark')=>'bk-'+(prefs.theme==='auto'?(app==='dark'?'night':'paper'):prefs.theme)
export function useBookPreference(){
  const [prefs,setPrefs]=useState(currentPreference)
  function update(patch:Partial<ReaderPreference>){
    const next=makePreference({...prefs,...patch})
    setPrefs(next)
    try{localStorage.setItem(key,JSON.stringify(next))}catch{/* use current settings for this session */}
  }
  return [prefs,update] as const
}
