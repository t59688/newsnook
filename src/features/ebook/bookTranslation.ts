
import type { TranslationLanguage } from '../translation/types'

/** Small, surrogate-safe slices keep a single long paragraph inside provider payload limits. */
export function splitBookTranslationText(raw:string,limit=1400):string[]{
  const result:string[]=[]
  let value=raw.trim()
  while(value.length>limit){
    const tail=value.slice(0,limit)
    const separator=Math.max(tail.lastIndexOf('。'),tail.lastIndexOf('！'),tail.lastIndexOf('？'),tail.lastIndexOf('. '),tail.lastIndexOf('! '),tail.lastIndexOf('? '))
    const blank=Math.max(tail.lastIndexOf(' '),tail.lastIndexOf('\n'))
    let end=separator>=limit*.55?separator+1:blank>=limit*.62?blank:limit
    const last=value.charCodeAt(end-1)
    if(last>=0xd800&&last<=0xdbff&&end>1)end--
    const piece=value.slice(0,end).trim()
    if(piece)result.push(piece)
    value=value.slice(end).trimStart()
  }
  if(value)result.push(value)
  return result
}

export function mergeBookTranslation(sizes:readonly number[],results:readonly (string|undefined)[],language?:TranslationLanguage){
  let offset=0
  return sizes.map(size=>{
    const parts=Array.from(results.slice(offset,offset+=size))
    if(parts.length!==size||!size||!parts.every(Boolean))return undefined
    return parts.join(language?.startsWith('zh-')||language==='ja'?'':' ')
  })
}

/** The translation service response can contain request details; never put it on the reading surface. */
export function describeBookTranslationError(error:unknown){
  const message=error instanceof Error?error.message:''
  if(/语言包|模型未下载|离线翻译|本地翻译|Bergamot 引擎/i.test(message))return '请在翻译设置中准备可用的本地语言包，或切换翻译服务。'
  if(/API Key|API 地址|未选.*模型|配置缺失|401|403/i.test(message))return '请检查翻译服务的地址、密钥和模型配置。'
  if(/429|quota|rate limit|额度/i.test(message))return '翻译服务暂时限流，请稍后重试。'
  return '翻译暂未完成。请检查连接后重试，已返回的译文会保留。'
}
