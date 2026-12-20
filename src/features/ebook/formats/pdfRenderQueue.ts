/** Keep WebView's single canvas thread out of a stampede during native scrolling. */
export function createPdfRenderQueue(capacity=2){
  let active=0
  const waiting:Array<()=>void>=[]
  return function add<T>(task:()=>Promise<T>,signal:AbortSignal):Promise<T>{
    return new Promise<T>((resolve,reject)=>{
      function release(){active--;waiting.shift()?.()}
      const run=()=>{
        signal.removeEventListener('abort',abort)
        if(signal.aborted){
          reject(signal.reason)
          waiting.shift()?.()
          return
        }
        active++
        void Promise.resolve().then(task).then(resolve,reject).finally(release)
      }
      const abort=()=>{
        const at=waiting.indexOf(run)
        if(at>=0)waiting.splice(at,1)
        reject(signal.reason)
      }
      if(signal.aborted){reject(signal.reason);return}
      if(active<capacity)run()
      else{waiting.push(run);signal.addEventListener('abort',abort,{once:true})}
    })
  }
}

export function pdfTaskDeadline<T>(work:Promise<T>,ms:number,signal?:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    const finish=()=>{clearTimeout(timeout);signal?.removeEventListener('abort',stop)}
    const stop=()=>{finish();reject(signal?.reason??new DOMException('Cancelled','AbortError'))}
    const timeout=setTimeout(()=>{finish();reject(new Error('本页载入超时，请重试。'))},ms)
    if(signal?.aborted)stop()
    else signal?.addEventListener('abort',stop,{once:true})
    work.then(value=>{finish();resolve(value)},error=>{finish();reject(error)})
  })
}
