import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

const name='virtual:newsnook-pdf-worker'
const id='\0'+name
const devPath='/__newsnook_pdf_worker__.mjs'

/** Keep the PDF worker an ES module for both PDF.js loading paths, without changing other workers. */
export function ebookPdfWorker():Plugin {
  let command:'build'|'serve'
  let base='/'
  const compatibleSource=()=>{
    const shim=readFileSync(new URL('../src/features/ebook/formats/pdfPromiseCompat.mjs',import.meta.url),'utf8')
    const upstream=readFileSync(new URL(import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')),'utf8')
    return shim+'\n'+upstream.replace(/^\/\/# sourceMappingURL=.*$/m,'')
  }
  return {
    name:'newsnook-ebook-pdf-worker',
    configResolved(config){command=config.command;base=config.base},
    configureServer(server){
      server.middlewares.use(devPath,(_request,response)=>{
        response.setHeader('Content-Type','text/javascript; charset=utf-8')
        response.setHeader('Cache-Control','no-store')
        response.end(compatibleSource())
      })
    },
    resolveId(source){return source===name?id:null},
    load(source){
      if(source!==id)return null
      if(command==='serve')return 'export default '+JSON.stringify(base.replace(/\/$/,'')+devPath)
      const asset=this.emitFile({type:'asset',name:'pdfCompatWorker.mjs',source:compatibleSource()})
      return 'export default import.meta.ROLLUP_FILE_URL_'+asset
    },
  }
}
