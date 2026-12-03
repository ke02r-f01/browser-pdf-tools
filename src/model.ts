export type ImageKind = 'jpg' | 'png'
export type Source = { id: string; file: File } & (
  | { kind: 'pdf'; pages: number; hasForms: boolean }
  | { kind: ImageKind; width: number; height: number }
)
export type SourceInfo = Omit<Extract<Source, { kind: 'pdf' }>, 'id' | 'file'> |
  Omit<Extract<Source, { kind: ImageKind }>, 'id' | 'file'>

const papers = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B5: [182, 257], Letter: [215.9, 279.4] } as const
export const paperNames = Object.keys(papers) as (keyof typeof papers)[]
export const pointsPerMm = 72 / 25.4
export const maxPageMm = 5080

export type SizeSettings = {
  mode: 'original' | 'paper' | 'custom'
  ppi: string
  paper: keyof typeof papers
  direction: 'auto' | 'portrait' | 'landscape'
  width: string
  height: string
  margin: string
}

export const defaultSize: SizeSettings = {
  mode: 'original', ppi: '96', paper: 'A4', direction: 'auto', width: '210', height: '297', margin: '0',
}

export function imageLayout(settings: SizeSettings, pixelsWide: number, pixelsHigh: number) {
  const margin = settings.mode === 'original' ? 0 : Number(settings.margin)
  let width: number
  let height: number
  if (settings.mode === 'original') {
    const ppi = Number(settings.ppi)
    if (!Number.isFinite(ppi) || ppi <= 0) throw new Error('解像度には0より大きい数を入力してください。')
    width = pixelsWide / ppi * 25.4
    height = pixelsHigh / ppi * 25.4
  } else if (settings.mode === 'paper') {
    [width, height] = papers[settings.paper]
    if (settings.direction === 'landscape' || (settings.direction === 'auto' && pixelsWide > pixelsHigh)) {
      [width, height] = [height, width]
    }
  } else {
    width = Number(settings.width)
    height = Number(settings.height)
  }
  if (![width, height].every((side) => Number.isFinite(side) && side > 0 && side <= maxPageMm)) {
    throw new Error('ページの幅と高さを0より大きく、5,080 mm以下にしてください。元画像モードでは解像度を調整できます。')
  }
  if (!Number.isFinite(margin) || margin < 0 || margin * 2 >= Math.min(width, height)) {
    throw new Error('余白は0以上で、ページの短い辺の半分未満にしてください。')
  }
  const scale = Math.min((width - 2 * margin) / pixelsWide, (height - 2 * margin) / pixelsHigh)
  return { width, height, imageWidth: pixelsWide * scale, imageHeight: pixelsHigh * scale }
}

export function pageIndices(value: string, total: number) {
  const normalized = value.normalize('NFKC').replace(/[、，]/g, ',').replace(/[‐‑–—−~〜]/g, '-').trim()
  if (!normalized) throw new Error('ページ番号かページ範囲を入力してください。')
  const indices = new Set<number>()
  for (const part of normalized.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim())
    if (!match) throw new Error('ページ範囲は「1, 3-5, 8」の形式で入力してください。')
    const start = Number(match[1])
    const end = Number(match[2] ?? match[1])
    if (start < 1 || start > end || end > total) {
      throw new Error(`ページ範囲は1〜${total}の間で、小さい番号から指定してください。`)
    }
    for (let page = start; page <= end; page++) indices.add(page - 1)
  }
  return [...indices]
}

export function baseName(value: string, fallback: string) {
  return value.replace(/\.(pdf|zip)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '') || fallback
}
