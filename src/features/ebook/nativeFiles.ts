import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type FolderBook={key:string;name:string;path:string;bytes:number;available:boolean}
export type ScanProgress={scanId:string;folders:number;visited:number;found:number;elapsedMs:number}
export type FolderResult={canceled?:true;denied?:true;unavailable?:true;selection?:string;entries?:FolderBook[];truncated?:boolean;progress?:ScanProgress}
export type SharedBookStatus='ready'|'permission'|'unavailable'
interface Plugin {
  chooseFolder(args:{scanId:string}):Promise<FolderResult>
  rescanFolder(args:{scanId:string;selection:string}):Promise<FolderResult>
  sharedStatus():Promise<{state:SharedBookStatus}>
  scanShared(args:{scanId:string}):Promise<FolderResult>
  cancelScan(args:{scanId:string}):Promise<void>
  addListener(event:'scanProgress',listener:(value:ScanProgress)=>void):Promise<PluginListenerHandle>
  forgetSelection(args:{selection:string}):Promise<void>
  stage(args:{selection:string;key:string}):Promise<{token:string;uri:string;name:string}>
  discard(args:{token:string}):Promise<void>
}
export const hasNativeBookFolder=()=>Capacitor.getPlatform()==='android'
const files=registerPlugin<Plugin>('EbookFiles')

export async function sharedBookStatus(){return (await files.sharedStatus()).state}
export function forgetBookScan(selection:string){return files.forgetSelection({selection})}

export async function scanNativeBooks({scanId,device,previousFolder,signal,onProgress}:{
  scanId:string;device:boolean;previousFolder?:string;signal:AbortSignal;onProgress:(value:ScanProgress)=>void
}):Promise<FolderResult>{
  const listener=await files.addListener('scanProgress',value=>{
    if(value.scanId===scanId&&!signal.aborted)onProgress(value)
  })
  const cancel=()=>{void files.cancelScan({scanId}).catch(()=>{})}
  try{
    signal.throwIfAborted()
    signal.addEventListener('abort',cancel,{once:true})
    const result=device?await files.scanShared({scanId}):previousFolder?await files.rescanFolder({scanId,selection:previousFolder}):await files.chooseFolder({scanId})
    if(signal.aborted&&result.selection)await forgetBookScan(result.selection).catch(()=>{})
    signal.throwIfAborted()
    return result
  }finally{
    signal.removeEventListener('abort',cancel)
    void listener.remove().catch(()=>{})
  }
}

export async function withScannedBook<T>(selection:string,key:string,consume:(f:File)=>Promise<T>):Promise<T>{
  const ref=await files.stage({selection,key})
  try{
    const response=await fetch(Capacitor.convertFileSrc(ref.uri))
    if(!response.ok)throw new Error('文件未能从已授权位置读取。')
    return await consume(new File([await response.blob()],ref.name))
  }finally{await files.discard({token:ref.token}).catch(()=>{})}
}
