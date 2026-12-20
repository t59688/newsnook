import { classifyBook, importFileLimit } from './model'
import type { FolderBook, ScanProgress } from './nativeFiles'

export type ScanCatalog={entries:FolderBook[];progress:ScanProgress;truncated:boolean;permit?:string;browserFiles?:File[]}
export type ScanSource='device'|'folder'

export const scanCatalogEntries=1200
export const emptyScanProgress=(scanId:string):ScanProgress=>({scanId,folders:0,visited:0,found:0,elapsedMs:0})

export function scanPath(path:string):string{
  return path.replace(/\bDownload(?=\/|$)/gi,'下载').replace(/\/+$/,'')
}

export function matchesCatalog(searchable:string,query:string){
  return query.trim().toLocaleLowerCase().split(/\s+/).every(token=>searchable.includes(token))
}

export async function catalogBrowserFiles(files:File[],scanId:string,signal:AbortSignal,onProgress:(p:ScanProgress)=>void):Promise<ScanCatalog>{
  const start=performance.now(),progress=emptyScanProgress(scanId)
  const folderNames=new Set<string>(),entries:FolderBook[]=[],browserFiles:File[]=[]
  let previous=start,truncated=false
  onProgress({...progress})
  for(let at=0;at<files.length;at++){
    signal.throwIfAborted()
    const file=files[at],path=(file.webkitRelativePath||file.name).split('/').slice(0,-1).join('/')
    progress.visited++;if(path)folderNames.add(path)
    const format=classifyBook(file.name)
    if(format){
      if(entries.length>=scanCatalogEntries){truncated=true;break}
      entries.push({key:String(browserFiles.length),name:file.name,path,bytes:file.size,available:file.size>0&&file.size<=importFileLimit(format)})
      browserFiles.push(file);progress.found++
    }
    if((at+1)%128===0&&performance.now()-previous>=8){
      progress.folders=folderNames.size;progress.elapsedMs=performance.now()-start
      onProgress({...progress});await new Promise(resolve=>setTimeout(resolve,0));previous=performance.now()
    }
  }
  progress.folders=folderNames.size;progress.elapsedMs=performance.now()-start
  return {entries,progress,truncated,browserFiles}
}

export function selectScanScope(current:ReadonlySet<string>,scope:readonly string[],select:boolean):Set<string>{
  const next=new Set(current)
  for(const key of scope)if(select)next.add(key);else next.delete(key)
  return next
}
