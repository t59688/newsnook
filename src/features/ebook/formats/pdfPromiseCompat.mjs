/**
 * WebView 110 has Promise but not this static method. Install only in the
 * lazy PDF entry and worker realms; never replace an available implementation.
 * @param {PromiseConstructor & {withResolvers?: unknown}} ctor
 */
export function installPdfPromiseCompat(ctor=Promise) {
  if(typeof ctor.withResolvers==='function')return
  Object.defineProperty(ctor,'withResolvers',{
    writable:true,configurable:true,
    value:function withResolvers(){
      let resolve, reject
      const promise=new this((fulfill,fail)=>{
        if(resolve!==undefined||reject!==undefined)throw new TypeError('Promise executor already initialized')
        resolve=fulfill
        reject=fail
      })
      if(typeof resolve!=='function'||typeof reject!=='function')throw new TypeError('Invalid Promise capability')
      return {promise,resolve,reject}
    },
  })
}
installPdfPromiseCompat()
