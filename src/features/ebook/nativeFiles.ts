import { Capacitor, registerPlugin } from '@capacitor/core'

export type FolderBook={key:string;name:string;path:string;bytes:number;available:boolean}
type FolderResult={canceled?:true;selection?:string;entries?:FolderBook[];truncated?:boolean}
interface Plugin {
  chooseFolder(): Promise<FolderResult>
  stage(args:{selection:string;key:string}):Promise<{token:string;uri:string;name:string}>
  discard(args:{token:string}):Promise<void>
}
export const hasNativeBookFolder=()=>Capacitor.getPlatform()==='android'
const files=registerPlugin<Plugin>('EbookFiles')

export function chooseBookFolder(){return files.chooseFolder()}

export async function withScannedBook<T>(selection:string,key:string,consume:(f:File)=>Promise<T>):Promise<T>{
  const ref=await files.stage({selection,key})
  try{
    const response=await fetch(Capacitor.convertFileSrc(ref.uri))
    if(!response.ok)throw new Error('文件未能从授权目录读取。')
    return await consume(new File([await response.blob()],ref.name))
  }finally{await files.discard({token:ref.token}).catch(()=>{})}
}
