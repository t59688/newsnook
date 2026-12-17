import type { PdfReadingPage } from './pdfReadingText'

export type ContentsEntry = { title: string; section: number; level?: number; target?: string }
export type BookChapter = { html: string; dispose?: () => void }
export type PdfRenderViewport = { index:number; width:number; height?:number; zoom:number; pixelBudget?:number }
export interface BookSession {
  count: number
  title: (index: number) => string
  toc: ContentsEntry[]
  chapter: (index: number) => Promise<BookChapter>
  text: (index: number) => Promise<string>
  dispose: () => void
  hasPdfCover?: () => Promise<boolean>
  pdfTranslationText?: (index: number) => Promise<string[]>
  pdfReadingPage?: (index: number) => Promise<PdfReadingPage>
  warmPdf?: (args: PdfRenderViewport) => void
  renderPdf?: (args: PdfRenderViewport & {
    canvas: HTMLCanvasElement; layer: HTMLDivElement; signal: AbortSignal; onTextReady?: () => void
  }) => Promise<void>
}
export type RequestPdfPassword = (incorrect: boolean) => Promise<string | undefined>
