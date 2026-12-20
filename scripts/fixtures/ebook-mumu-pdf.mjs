import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function mumuPdf(id) {
  if (!/^\d{8,20}$/.test(id)) throw new Error('Invalid QA fixture identifier')
  const stream = body => '<< /Length ' + Buffer.byteLength(body) + ' >>\nstream\n' + body + '\nendstream'
  const page = content => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 500] /Resources << /Font << /F1 5 0 R >> >> /Contents '+content+' 0 R >>'
  const ink = (words, y = 432) => 'BT /F1 20 Tf 33 '+y+' Td ('+words+') Tj ET'
  const picture = 'q 180 0 0 220 90 140 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID CB6533CB6533CB6533CB6533> EI Q'
  const first = [
    ink('MuMu PDF compatibility proof'), ink('TEST RUN '+id,395),
    ink('Readable text follows the reader theme.',354), ink('The next page keeps its original artwork.',313)
  ].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 10 0 R /PageLabels << /Nums [0 << /S /A >> 1 << /S /R >> 2 << /S /D >>] >> >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R 8 0 R] /Count 3 >>',
    page(4), stream(first), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    page(7), stream(picture), page(9), stream(ink('MuMu PDF third page')),
    '<< /Type /Outlines /First 11 0 R /Last 11 0 R /Count 1 >>',
    '<< /Title (MuMu third page outline) /Parent 10 0 R /Dest [8 0 R /Fit] >>',
  ]
  let result = '%PDF-1.7\n'
  const offsets=objects.map((object,index)=>{
    const offset=Buffer.byteLength(result)
    result+=(index+1)+' 0 obj\n'+object+'\nendobj\n'
    return String(offset).padStart(10,'0')+' 00000 n \n'
  })
  const xref=Buffer.byteLength(result)
  return Buffer.from(result+'xref\n0 '+(offsets.length+1)+'\n0000000000 65535 f \n'+offsets.join('')+
    'trailer\n<< /Root 1 0 R /Size '+(offsets.length+1)+' >>\nstartxref\n'+xref+'\n%%EOF')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  writeFileSync(process.argv[2],mumuPdf(process.argv[3]))
}
