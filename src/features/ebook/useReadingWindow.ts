import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { setReaderWindow } from '../../lib/deviceMediaControls'

export function useReadingWindow(immersive:boolean,keepAwake:boolean){
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return
    return ()=>{void setReaderWindow(false,false)}
  },[])
  useEffect(()=>{
    if(Capacitor.isNativePlatform())void setReaderWindow(immersive,keepAwake)
  },[immersive,keepAwake])
  useEffect(()=>{
    if(!keepAwake || Capacitor.isNativePlatform() || !navigator.wakeLock)return
    let active=true, pending=false, lock:WakeLockSentinel|undefined
    const sync=()=>{
      if(!active||document.hidden||pending||(lock&&!lock.released))return
      pending=true
      void navigator.wakeLock.request('screen').then(value=>{
        if(active&&!document.hidden)lock=value
        else void value.release().catch(()=>{})
      }).catch(()=>{}).finally(()=>{pending=false})
    }
    sync();document.addEventListener('visibilitychange',sync)
    return ()=>{active=false;document.removeEventListener('visibilitychange',sync);void lock?.release().catch(()=>{})}
  },[keepAwake])
}
