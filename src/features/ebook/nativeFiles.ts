import { Capacitor, registerPlugin } from '@capacitor/core'

export type FolderBook={key:string;name:string;path:string;bytes:number;available:boolean}
type FolderResult={canceled?:true;denied?:true;unavailable?:true;selection?:string;entries?:FolderBook[];truncated?:boolean;scanMillis?:number}
export type SharedBookStatus='ready'|'permission'|'unavailable'
interface Plugin {
  chooseFolder(): Promise<FolderResult>
  sharedStatus(): Promise<{state:SharedBookStatus}>
  scanShared(): Promise<FolderResult>
  cancelShared(): Promise<void>
  forgetSelection(args:{selection:string}):Promise<void>
  stage(args:{selection:string;key:string}):Promise<{token:string;uri:string;name:string}>
  discard(args:{token:string}):Promise<void>
}
export const hasNativeBookFolder=()=>Capacitor.getPlatform()==='android'
const files=registerPlugin<Plugin>('EbookFiles')

export function chooseBookFolder(){return files.chooseFolder()}
export async function sharedBookStatus(){return (await files.sharedStatus()).state}
export function scanSharedBooks(){return files.scanShared()}
export function cancelSharedBooks(){return files.cancelShared()}
export function forgetBookScan(selection:string){return files.forgetSelection({selection})}

export async function withScannedBook<T>(selection:string,key:string,consume:(f:File)=>Promise<T>):Promise<T>{
  const ref=await files.stage({selection,key})
  try{
    const response=await fetch(Capacitor.convertFileSrc(ref.uri))
    if(!response.ok)throw new Error('文件未能从已授权位置读取。')
    return await consume(new File([await response.blob()],ref.name))
  }finally{await files.discard({token:ref.token}).catch(()=>{})}
}
