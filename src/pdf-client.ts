import type { ImageKind, SizeSettings, SourceInfo } from './model'

export type MergeInput = { file: File } & ({ kind: 'pdf' } | { kind: ImageKind; size: SizeSettings })
export type PdfRequest =
  | { type: 'inspect'; file: File; pdfOnly: boolean }
  | { type: 'merge'; inputs: MergeInput[] }
  | { type: 'split'; file: File; groups: number[][]; name: string }

export type PdfResult = SourceInfo | Blob
export type PdfResponse = { result: PdfResult } | { error: string }

export function runPdf(request: Extract<PdfRequest, { type: 'inspect' }>): Promise<SourceInfo>
export function runPdf(request: Exclude<PdfRequest, { type: 'inspect' }>): Promise<Blob>
export function runPdf(request: PdfRequest): Promise<PdfResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<PdfResponse>) => {
      worker.terminate()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('PDF処理を続けられませんでした。ファイル数を減らして再度お試しください。'))
    }
    worker.postMessage(request)
  })
}
