/** Per-document, byte-bounded LRU for native pixels or complete browser canvases. */
export function createPdfSurfaceCache<T>(maxBytes:number,maxEntries:number){
  const entries=new Map<string,{value:T;bytes:number}>()
  let used=0
  return {
    get(key:string){
      const entry=entries.get(key)
      if(!entry)return undefined
      entries.delete(key);entries.set(key,entry)
      return entry.value
    },
    put(key:string,value:T,bytes:number){
      if(bytes>maxBytes||maxEntries<1)return
      const previous=entries.get(key)
      if(previous){used-=previous.bytes;entries.delete(key)}
      entries.set(key,{value,bytes});used+=bytes
      while(used>maxBytes||entries.size>maxEntries){
        const first=entries.keys().next().value
        if(first===undefined)break
        used-=entries.get(first)!.bytes;entries.delete(first)
      }
    },
    clear(){entries.clear();used=0},
  }
}
