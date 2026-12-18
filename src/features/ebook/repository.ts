import type { Annotation, Book, ReadingPlace } from './model'

const NAME = 'newsnook:private-ebook-library'
let connection: Promise<IDBDatabase> | undefined

function db(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve,reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('当前设备环境无法保存离线图书。')); return }
      const request=indexedDB.open(NAME,1)
      request.onupgradeneeded=()=>{
        const database=request.result
        database.createObjectStore('books',{keyPath:'id'})
        database.createObjectStore('content')
        database.createObjectStore('annotations',{keyPath:'id'}).createIndex('bookId','bookId')
      }
      request.onerror=()=>reject(request.error)
      request.onblocked=()=>reject(new Error('书架已在其他页面打开。请关闭旧页面后重试。'))
      request.onsuccess=()=>{
        const result=request.result
        result.onversionchange=()=>{result.close();connection=undefined}
        resolve(result)
      }
    }).catch((err:unknown)=>{connection=undefined;throw err})
  }
  return connection
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, fn:(transaction:IDBTransaction)=>Promise<T>): Promise<T> {
  const transaction=(await db()).transaction(stores,mode)
  const completed=new Promise<void>((resolve,reject)=>{
    transaction.oncomplete=()=>resolve()
    transaction.onabort=()=>reject(transaction.error ?? new Error('书架保存未完成。'))
  })
  try {
    const [result]=await Promise.all([fn(transaction),completed])
    return result
  } catch (err) {
    try { transaction.abort() } catch { /* already finished */ }
    throw err
  }
}

export const booksRepository = {
  list:()=>tx<Book[]>(['books'],'readonly',async t=>req(t.objectStore('books').getAll())),
  get:(id:string)=>tx<Book|undefined>(['books'],'readonly',async t=>req(t.objectStore('books').get(id))),
  content:(id:string)=>tx<Blob|undefined>(['content'],'readonly',async t=>req(t.objectStore('content').get(id))),
  async insert(book:Book, content: Blob): Promise<boolean> {
    return tx(['books','content'],'readwrite',async t=>{
      if (await req(t.objectStore('books').getKey(book.id))) return false
      await Promise.all([req(t.objectStore('books').add(book)),req(t.objectStore('content').add(content,book.id))])
      return true
    })
  },
  update(id:string,patch:Pick<Partial<Book>,'title'|'author'|'favorite'|'shelf'|'openedAt'|'progress'|'cover'|'coverDesign'|'coverChecked'|'coverRevision'> & {place?:ReadingPlace}):Promise<Book|undefined> {
    return tx(['books'],'readwrite',async t=>{
      const store=t.objectStore('books')
      const previous=await req<Book|undefined>(store.get(id))
      if(!previous)return
      const next={...previous,...patch}
      await req(store.put(next))
      return next
    })
  },
  annotationArchive:()=>tx<Annotation[]>(['annotations'],'readonly',async t=>req(t.objectStore('annotations').getAll())),
  annotations:(id:string)=>tx<Annotation[]>(['annotations'],'readonly',async t=>req(t.objectStore('annotations').index('bookId').getAll(id))),
  putAnnotation:(item:Annotation)=>tx(['annotations','books'],'readwrite',async t=>{
    if(!await req(t.objectStore('books').getKey(item.bookId))) throw new Error('此书已从书架移除。')
    await req(t.objectStore('annotations').put(item))
  }),
  editNote:(id:string,value:string)=>tx<Annotation|undefined>(['annotations'],'readwrite',async t=>{
    const text=value.trim()
    const store=t.objectStore('annotations')
    const note=await req<Annotation|undefined>(store.get(id))
    if(!note||note.kind!=='note')return
    if(!text||text.length>2500)throw new Error('请输入 1 至 2500 字的笔记。')
    const next={...note,label:text,updatedAt:Date.now()}
    await req(store.put(next))
    return next
  }),
  removeAnnotation:(id:string)=>tx(['annotations'],'readwrite',async t=>{await req(t.objectStore('annotations').delete(id))}),
  delete:(id:string)=>tx(['books','content','annotations'],'readwrite',async t=>{
    const annotations=t.objectStore('annotations')
    const ids=await req(annotations.index('bookId').getAllKeys(id))
    await Promise.all([
      req(t.objectStore('books').delete(id)),req(t.objectStore('content').delete(id)),
      ...ids.map(key=>req(annotations.delete(key))),
    ])
  }),
}
