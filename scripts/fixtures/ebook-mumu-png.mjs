import { inflateSync } from 'node:zlib'

// Read PNG pixels from adb screencap. This deliberately supports only the RGB/RGBA,
// non-interlaced 8-bit output of the device capture command.
export function pdfFixtureInk(bytes) {
  const [width,height]=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)]
  const channels=bytes[25]===6?4:bytes[25]===2?3:0
  if(!channels||bytes[24]!==8||bytes[28]!==0||width*height>12_000_000)
    throw new Error('Unexpected MuMu screenshot layout.')
  const chunks=[]
  for(let n=8;n+12<=bytes.length;){
    const size=bytes.readUInt32BE(n),kind=bytes.toString('ascii',n+4,n+8)
    if(n+size+12>bytes.length)throw new Error('Incomplete MuMu screenshot.')
    if(kind==='IDAT')chunks.push(bytes.subarray(n+8,n+8+size))
    n+=size+12
  }
  const columns=width*channels
  const entries=inflateSync(Buffer.concat(chunks),{maxOutputLength:height*(columns+1)})
  if(entries.length!==height*(columns+1))throw new Error('Invalid MuMu screenshot.')
  let previous=Buffer.alloc(columns),current=Buffer.alloc(columns),n=0,count=0,ySum=0
  for(let y=0;y<height;y++){
    const filter=entries[n++]
    if(filter>4)throw new Error('Unsupported screenshot filter.')
    for(let i=0;i<columns;i++){
      const a=i>=channels?current[i-channels]:0,b=previous[i],c=i>=channels?previous[i-channels]:0
      let predict=0
      if(filter===1)predict=a
      if(filter===2)predict=b
      if(filter===3)predict=(a+b)>>>1
      if(filter===4){
        const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c)
        predict=da<=db&&da<=dc?a:db<=dc?b:c
      }
      current[i]=(entries[n++]+predict)&255
    }
    for(let i=0;i<columns;i+=channels){
      if(Math.abs(current[i]-203)<=3&&Math.abs(current[i+1]-101)<=3&&Math.abs(current[i+2]-51)<=3){
        count++;ySum+=y
      }
    }
    ;[previous,current]=[current,previous]
  }
  return {count, centerY:count?ySum/count:0}
}
