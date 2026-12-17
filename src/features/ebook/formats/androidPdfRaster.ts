import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { pdfTaskDeadline } from './pdfRenderQueue'

type NativePdf={render(args:{source:string;index:number;width:number;height:number}):Promise<{uri:string;token:string}>;release(args:{token:string}):Promise<void>}
const native=registerPlugin<NativePdf>('EbookPdf')
const CHUNK=1024*1024

function asBase64(blob:Blob){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(reader.error)
    reader.onload=()=>resolve(String(reader.result).split(',')[1]??'')
    reader.readAsDataURL(blob)
  })
}

/** Stage on demand in the app's private cache; send only descriptors to the isolated PdfRenderer. */
export function createAndroidPdfRaster(blob:Blob){
  const enabled=Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('EbookPdf')
  const id=enabled?crypto.randomUUID():''
  const path='ebook-native-pdf/'+id+'.pdf'
  let staged:Promise<void>|null=null,closed=false
  const cleanup=()=>Filesystem.deleteFile({path,directory:Directory.Cache}).catch(()=>{})
  const stage=()=>{
    if(staged)return staged
    staged=(async()=>{
      for(let offset=0;offset<blob.size;offset+=CHUNK){
        if(closed)throw new DOMException('Reader closed','AbortError')
        const data=await asBase64(blob.slice(offset,offset+CHUNK))
        const args={path,data,directory:Directory.Cache,recursive:true}
        if(offset===0)await Filesystem.writeFile(args)
        else await Filesystem.appendFile(args)
      }
    })().catch(async error=>{await cleanup();staged=null;throw error})
    return staged
  }
  return {
    enabled,
    async paint(index:number,width:number,height:number,canvas:HTMLCanvasElement,signal:AbortSignal){
      if(!enabled||closed||signal.aborted)throw new Error('本机原版渲染不可用。')
      await pdfTaskDeadline(stage(),14000,signal)
      if(closed||signal.aborted)throw signal.reason??new DOMException('Reader closed','AbortError')
      const pending=native.render({source:id,index,width,height})
      // If the reader moved away while the native worker was busy, still release its result.
      let result:{token:string;uri:string}|undefined
      try{
        result=await pdfTaskDeadline(pending,11000,signal)
        const asset=await fetch(Capacitor.convertFileSrc(result.uri),{signal})
        if(!asset.ok)throw new Error('本机原版画面无法读取。')
        const image=await createImageBitmap(await asset.blob())
        try{
          if(signal.aborted)throw signal.reason
          canvas.width=image.width;canvas.height=image.height
          const context=canvas.getContext('2d',{willReadFrequently:true})
          if(!context)throw new Error('无法创建本页的绘制缓冲。')
          context.drawImage(image,0,0)
          // Flush the software canvas before dropping the native frame.
          context.getImageData(0,0,1,1)
        }finally{image.close()}
      }finally{
        if(result)void native.release({token:result.token}).catch(()=>{})
        else void pending.then(value=>native.release({token:value.token})).catch(()=>{})
      }
    },
    dispose(){closed=true;if(staged)void staged.then(cleanup,cleanup)},
  }
}

export function hasPdfInk(pixels:Uint8ClampedArray){
  // Use a bounded RGB sample; any suspiciously white native raster can be independently decoded.
  const step=Math.max(1,Math.floor(pixels.length/4/32_000))*4
  for(let at=0;at+3<pixels.length;at+=step)
    if(pixels[at+3]>8&&Math.min(pixels[at],pixels[at+1],pixels[at+2])<241)return true
  return false
}
