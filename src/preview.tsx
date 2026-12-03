import { ChevronLeft, ChevronRight, Eye, FileText } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { imageLayout } from './model'
import type { SizeSettings, Source } from './model'

export function useObjectUrl(blob: Blob | undefined) {
  const [value, setValue] = useState<{ blob: Blob; url: string }>()
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setValue({ blob, url })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return value && value.blob === blob ? value.url : undefined
}

function PdfCanvas({ document, page, onSize }: {
  document: PDFDocumentProxy
  page: number
  onSize: (size: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    let cancelled = false
    let rendering: RenderTask | undefined
    async function draw() {
      try {
        const proxy = await document.getPage(page)
        if (cancelled || !canvas.current) return
        const full = proxy.getViewport({ scale: 1 })
        const scale = Math.min(260 / full.width, 230 / full.height)
        const density = Math.min(window.devicePixelRatio || 1, 2)
        const viewport = proxy.getViewport({ scale: scale * density })
        const target = canvas.current
        target.width = Math.ceil(viewport.width)
        target.height = Math.ceil(viewport.height)
        target.style.width = `${full.width * scale}px`
        rendering = proxy.render({ canvas: target, viewport })
        await rendering.promise
        if (cancelled) return
        onSize(mm(full.width * 25.4 / 72, full.height * 25.4 / 72))
        setState('ready')
      } catch {
        if (!cancelled) setState('error')
      }
    }
    void draw()
    return () => {
      cancelled = true
      rendering?.cancel()
    }
  }, [document, page, onSize])
  return <>
    {state === 'loading' && <p className="preview-message" role="status">読み込み中…</p>}
    {state === 'error' && <p className="preview-message" role="status">このページのプレビューを表示できません。</p>}
    <canvas ref={canvas} hidden={state !== 'ready'} role="img" aria-label={`PDFの${page}ページ目`} />
  </>
}

function PdfPreview({ file, page, onSize }: { file: File; page: number; onSize: (size: string) => void }) {
  const [document, setDocument] = useState<PDFDocumentProxy>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let task: PDFDocumentLoadingTask | undefined
    let cancelled = false
    async function load() {
      try {
        const [pdfjs, worker, data] = await Promise.all([
          import('pdfjs-dist/legacy/build/pdf.mjs'),
          import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
          file.arrayBuffer(),
        ])
        if (cancelled) return
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const root = new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.href)
        task = pdfjs.getDocument({
          data,
          cMapUrl: new URL('cmaps/', root).href,
          cMapPacked: true,
          standardFontDataUrl: new URL('standard_fonts/', root).href,
          wasmUrl: new URL('wasm/', root).href,
          iccUrl: new URL('iccs/', root).href,
        })
        const loaded = await task.promise
        if (!cancelled) setDocument(loaded)
      } catch {
        if (!cancelled) setError(true)
      }
    }
    void load()
    return () => {
      cancelled = true
      void task?.destroy().catch(() => undefined)
    }
  }, [file])
  if (error) return <p className="preview-message" role="status">このPDFのプレビューを表示できません。</p>
  if (!document) return <p className="preview-message" role="status">読み込み中…</p>
  return <PdfCanvas key={page} document={document} page={page} onSize={onSize} />
}

export function mm(width: number, height: number) {
  const formatter = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
  return `${formatter.format(width)} × ${formatter.format(height)} mm`
}

function ImageSheet({ source, settings }: { source: Extract<Source, { kind: 'jpg' | 'png' }>; settings: SizeSettings }) {
  const url = useObjectUrl(source.file)
  try {
    const layout = imageLayout(settings, source.width, source.height)
    return <div className="image-sheet" style={{ aspectRatio: layout.width / layout.height, width: Math.min(260, 230 * layout.width / layout.height) }}>
      {url && <img src={url} alt={source.file.name} style={{
        width: `${layout.imageWidth / layout.width * 100}%`,
        height: `${layout.imageHeight / layout.height * 100}%`,
      }} />}
    </div>
  } catch {
    return <p className="preview-message">ページ寸法と余白を確認してください。</p>
  }
}

export function Preview({ source, settings, sourcePage, current, total, onPage }: {
  source?: Source
  settings: SizeSettings
  sourcePage: number
  current: number
  total: number
  onPage: (page: number) => void
}) {
  const [pdfSize, setPdfSize] = useState('')
  const pdfKey = `${source?.id}-${sourcePage}`
  const size = pdfSize.startsWith(`${pdfKey}:`) ? pdfSize.slice(pdfKey.length + 1) : ''
  const reportSize = useCallback((value: string) => setPdfSize(`${pdfKey}:${value}`), [pdfKey])
  let dimensions = size
  if (source && source.kind !== 'pdf') {
    try {
      const layout = imageLayout(settings, source.width, source.height)
      dimensions = mm(layout.width, layout.height)
    } catch {
      dimensions = ''
    }
  }
  return <section className="card preview-card" aria-label="ページプレビュー">
    <div className="preview-header">
      <h2><Eye size={17} aria-hidden="true" /> プレビュー</h2>
      {source && <span className="measure">{dimensions}</span>}
    </div>
    <div className="preview-stage">
      {!source && <div className="empty-preview">
        <div className="paper-drawing" aria-hidden="true">
          <div className="paper-back" />
          <div className="paper-front"><FileText size={35} strokeWidth={1.35} /></div>
        </div>
        <p>追加したファイルをここに表示</p>
      </div>}
      {source?.kind === 'pdf' && <PdfPreview key={source.id} file={source.file} page={sourcePage} onSize={reportSize} />}
      {source && source.kind !== 'pdf' && <ImageSheet key={source.id} source={source} settings={settings} />}
    </div>
    <div className="preview-footer">
      {source && <span className="preview-filename" title={source.file.name}>{source.file.name}</span>}
      <div className="page-controls" aria-label="プレビューのページ送り">
        <button type="button" className="icon-button" aria-label="前のページ" disabled={current <= 1} onClick={() => onPage(current - 1)}><ChevronLeft size={18} /></button>
        <span aria-live="polite">{total ? current : '–'} / {total || '–'}</span>
        <button type="button" className="icon-button" aria-label="次のページ" disabled={current >= total} onClick={() => onPage(current + 1)}><ChevronRight size={18} /></button>
      </div>
    </div>
  </section>
}
