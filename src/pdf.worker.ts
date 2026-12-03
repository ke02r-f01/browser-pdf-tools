/// <reference lib="webworker" />

import { orientation } from 'exifr'
import { zipSync } from 'fflate'
import { PDFDocument, concatTransformationMatrix, popGraphicsState, pushGraphicsState } from 'pdf-lib'
import { imageLayout, pointsPerMm } from './model'
import type { ImageKind, SourceInfo } from './model'
import type { MergeInput, PdfRequest, PdfResponse, PdfResult } from './pdf-client'

const scope = self as unknown as DedicatedWorkerGlobalScope

function kindOf(file: File) {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return 'pdf'
  if (/\.jpe?g$/i.test(file.name) || file.type === 'image/jpeg') return 'jpg'
  if (/\.png$/i.test(file.name) || file.type === 'image/png') return 'png'
  return null
}

async function loadPdf(file: File) {
  try {
    const document = await PDFDocument.load(await file.arrayBuffer())
    if (document.getPageCount() === 0) throw new Error('empty')
    return document
  } catch (error) {
    if (error instanceof Error && /encrypted/i.test(error.message)) {
      throw new Error(`「${file.name}」は暗号化されているため処理できません。`)
    }
    throw new Error(`「${file.name}」をPDFとして読み込めませんでした。ファイルが開けるか確認してください。`)
  }
}

// EXIF transforms in PDF coordinates, within a unit square.
const transforms = [
  [1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 1, 0], [-1, 0, 0, -1, 1, 1], [1, 0, 0, -1, 0, 1],
  [0, -1, -1, 0, 1, 1], [0, -1, 1, 0, 0, 1], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, 1, 0],
] as const

async function embedImage(document: PDFDocument, file: File, kind: ImageKind) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const image = kind === 'jpg' ? await document.embedJpg(bytes) : await document.embedPng(bytes)
    const tag = await orientation(bytes).catch(() => undefined)
    const turn = typeof tag === 'number' && Number.isInteger(tag) && tag >= 1 && tag <= 8 ? tag : 1
    const width = turn >= 5 ? image.height : image.width
    const height = turn >= 5 ? image.width : image.height
    if (width <= 0 || height <= 0) throw new Error('empty image')
    return { image, width, height, transform: transforms[turn - 1] }
  } catch {
    throw new Error(`「${file.name}」を画像として読み込めませんでした。対応するJPEGまたはPNGを選んでください。`)
  }
}

async function inspect(file: File, pdfOnly: boolean): Promise<SourceInfo> {
  const kind = kindOf(file)
  if (kind === 'pdf') {
    const document = await loadPdf(file)
    return {
      kind,
      pages: document.getPageCount(),
      hasForms: Boolean(document.catalog.getAcroForm()),
    }
  }
  if (pdfOnly || !kind) {
    const formats = pdfOnly ? 'PDF' : 'PDF・JPEG・PNG'
    throw new Error(`「${file.name}」は対象外の形式です。${formats}を選んでください。`)
  }
  const { width, height } = await embedImage(await PDFDocument.create(), file, kind)
  return { kind, width, height }
}

function makeBlob(bytes: Uint8Array, type: string) {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type })
}

async function merge(inputs: MergeInput[]) {
  const output = await PDFDocument.create()
  for (const input of inputs) {
    if (input.kind === 'pdf') {
      const document = await loadPdf(input.file)
      const pages = await output.copyPages(document, document.getPageIndices())
      pages.forEach((page) => output.addPage(page))
      continue
    }
    const { image, width, height, transform } = await embedImage(output, input.file, input.kind)
    const layout = imageLayout(input.size, width, height)
    const page = output.addPage([layout.width * pointsPerMm, layout.height * pointsPerMm])
    const imageWidth = layout.imageWidth * pointsPerMm
    const imageHeight = layout.imageHeight * pointsPerMm
    const [a, b, c, d, e, f] = transform
    const x = (page.getWidth() - imageWidth) / 2
    const y = (page.getHeight() - imageHeight) / 2
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(a * imageWidth, b * imageHeight, c * imageWidth, d * imageHeight, x + e * imageWidth, y + f * imageHeight),
    )
    page.drawImage(image, { x: 0, y: 0, width: 1, height: 1 })
    page.pushOperators(popGraphicsState())
  }
  return makeBlob(await output.save(), 'application/pdf')
}

async function split(file: File, groups: number[][], name: string) {
  const source = await loadPdf(file)
  const files: Record<string, Uint8Array> = {}
  for (const [index, group] of groups.entries()) {
    const output = await PDFDocument.create()
    const pages = await output.copyPages(source, group)
    pages.forEach((page) => output.addPage(page))
    const bytes = await output.save()
    if (groups.length === 1) return makeBlob(bytes, 'application/pdf')
    const suffix = String(index + 1).padStart(String(groups.length).length, '0')
    files[`${name}-${suffix}.pdf`] = bytes
  }
  return makeBlob(zipSync(files, { level: 0 }), 'application/zip')
}

async function process(request: PdfRequest): Promise<PdfResult> {
  switch (request.type) {
    case 'inspect': return inspect(request.file, request.pdfOnly)
    case 'merge': return merge(request.inputs)
    case 'split': return split(request.file, request.groups, request.name)
  }
}

scope.onmessage = async ({ data }: MessageEvent<PdfRequest>) => {
  try {
    scope.postMessage({ result: await process(data) } satisfies PdfResponse)
  } catch (error) {
    scope.postMessage({
      error: error instanceof Error ? error.message : 'PDFを処理できませんでした。',
    } satisfies PdfResponse)
  }
}
