import { useEffect, useState } from 'react'
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium } from 'lucide-react'
import { subscribeBatteryStatus, type BatteryStatus } from '../../lib/batteryStatus'

export function ReadingStatus(){
  const [time,setTime]=useState(()=>new Date()),[battery,setBattery]=useState<BatteryStatus|null>(null)
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>
    const start=()=>{
      clearTimeout(timer)
      setTime(new Date())
      if(!document.hidden)timer=setTimeout(start,60_020-Date.now()%60_000)
    }
    start()
    document.addEventListener('visibilitychange',start)
    const unsubscribe=subscribeBatteryStatus(setBattery)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',start);unsubscribe()}
  },[])
  const level=battery?Math.round(battery.level*100):null
  const Icon=battery?.charging?BatteryCharging:level!==null&&level<=20?BatteryLow:level!==null&&level<70?BatteryMedium:BatteryFull
  return <div className="bk-reading-status">
    <time dateTime={time.toISOString()}>{time.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:false})}</time>
    {level!==null&&<span aria-label={'电量 '+level+'%'+(battery?.charging?'，充电中':'')} role="img"><Icon size={16}/>{level}%</span>}
  </div>
}
