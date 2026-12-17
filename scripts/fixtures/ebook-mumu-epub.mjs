import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'

/** Original self-generated QA content, with chapters long enough to require touch scrolling. */
export async function mumuEpub(title) {
  const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false})
  await zip.add('mimetype',new TextReader('application/epub+zip'),{level:0})
  const container='<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  const pkg='<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">'+title+'</dc:identifier><dc:title>'+title+'</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ink" href="seal.png" media-type="image/png"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'
  const wrap=body=>'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>'+body+'</body></html>'
  for(const [path,content] of Object.entries({
    'META-INF/container.xml':container,'OPS/book.opf':pkg,
    'OPS/nav.xhtml':wrap('<nav epub:type="toc"><ol><li><a href="a.xhtml">Folio opening</a></li><li><a href="b.xhtml">Folio arrival</a></li></ol></nav>'),
    'OPS/a.xhtml':wrap('<h1>Folio opening</h1>'+Array.from({length:12},(_,i)=>'<p>'+String(i+1)+'. The observatory opened before sunrise. A folded map marked the path above the fog.</p>').join('')),
    'OPS/b.xhtml':wrap('<h1>Folio arrival</h1><img src="seal.png" alt="Folio seal"/><p>The last observation was entered at dawn.</p>'),
  }))await zip.add(path,new TextReader(content))
  // Unique #CB6533 pixels distinguish the second chapter from shell accessibility nodes.
  const ink='iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAAm0lEQVR4nO3SMRHAIAAEQYglNKEWU1EAZ2C3/e7m59lrcPc9NgRqHhQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJAQaAgUBAoCBQECgIFgYJA4+0HjbwB4/e7OUkAAAAASUVORK5CYII='
  await zip.add('OPS/seal.png',new Uint8ArrayReader(Buffer.from(ink,'base64')))
  return Buffer.from(await zip.close())
}
