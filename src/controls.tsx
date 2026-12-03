import { Download, FilePlus2, LoaderCircle, Upload } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { maxPageMm, paperNames } from './model'
import type { SizeSettings } from './model'
import { useObjectUrl } from './preview'

export function useJob() {
  const running = useRef(false)
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [output, setOutput] = useState<{ blob: Blob; name: string }>()
  const errorBox = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (errors.length) errorBox.current?.focus()
  }, [errors])

  function clear() {
    setErrors([])
    setOutput(undefined)
  }

  function showErrors(messages: string[]) {
    setErrors(messages)
  }

  async function run(label: string, work: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setErrors([])
    setBusy(label)
    try {
      await work()
    } catch (error) {
      showErrors([error instanceof Error ? error.message : '処理を完了できませんでした。'])
    } finally {
      running.current = false
      setBusy('')
    }
  }

  return { busy, errors, output, errorBox, clear, showErrors, run, setOutput }
}

export function FilePicker({ pdfOnly = false, hasFiles, disabled, onFiles }: {
  pdfOnly?: boolean
  hasFiles: boolean
  disabled: boolean
  onFiles: (files: File[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const button = hasFiles ? (pdfOnly ? 'PDFを入れ替え' : 'ファイルを追加') : 'ファイルを選ぶ'
  return <div className={`drop-area ${dragging ? 'dragging' : ''} ${hasFiles ? 'compact' : ''}`}
    onDragOver={(event) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
      if (!disabled) setDragging(true)
    }}
    onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false)
    }}
    onDrop={(event) => {
      if (!event.dataTransfer.files.length) return
      event.preventDefault()
      setDragging(false)
      if (!disabled) onFiles(Array.from(event.dataTransfer.files))
    }}>
    <input ref={input} type="file" name="files" aria-label={pdfOnly ? '分割するPDFを選択' : '結合するファイルを選択'}
      accept={pdfOnly ? '.pdf,application/pdf' : '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'}
      multiple={!pdfOnly} disabled={disabled} hidden onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        if (files.length) onFiles(files)
      }} />
    {!hasFiles && <span className="upload-symbol"><Upload size={22} strokeWidth={1.7} aria-hidden="true" /></span>}
    <div className="drop-copy">
      {!hasFiles && <strong>{pdfOnly ? 'PDFをここにドロップ' : '画像やPDFをここにドロップ'}</strong>}
      <span>{pdfOnly ? 'PDF 1ファイル' : 'PDF / JPEG / PNG'}</span>
    </div>
    <button type="button" className="button secondary" disabled={disabled} onClick={() => input.current?.click()}>
      <FilePlus2 size={17} aria-hidden="true" /> {button}
    </button>
  </div>
}

export function SizeFields({ settings, onChange }: { settings: SizeSettings; onChange: (value: SizeSettings) => void }) {
  const id = useId()
  const number = (key: 'ppi' | 'width' | 'height' | 'margin', label: string) =>
    <label className="field">
      <span>{label}</span>
      <input name={`${id}-${key}`} type="number" inputMode="decimal" autoComplete="off" step="any"
        min={key === 'margin' ? 0 : undefined} max={key === 'width' || key === 'height' ? maxPageMm : undefined}
        value={settings[key]} onChange={(event) => onChange({ ...settings, [key]: event.target.value })} />
    </label>
  return <div className="size-fields">
    <div className="field">
      <label htmlFor={`${id}-mode`}>ページサイズ</label>
      <select id={`${id}-mode`} name={`${id}-mode`} value={settings.mode} onChange={(event) => onChange({ ...settings, mode: event.target.value as SizeSettings['mode'] })}>
        <option value="original">元画像のサイズ</option>
        <option value="paper">定型用紙</option>
        <option value="custom">自由に指定</option>
      </select>
    </div>
    {settings.mode === 'original' && <>
      {number('ppi', '解像度（ppi）')}
      <p className="hint size-hint">画像のピクセル数を維持し、指定のppiでページ寸法に換算します。</p>
    </>}
    {settings.mode === 'paper' && <>
      <div className="field"><label htmlFor={`${id}-paper`}>用紙</label>
        <select id={`${id}-paper`} name={`${id}-paper`} value={settings.paper} onChange={(event) => onChange({ ...settings, paper: event.target.value as SizeSettings['paper'] })}>
          {paperNames.map((paper) => <option key={paper}>{paper}</option>)}
        </select>
      </div>
      <div className="field"><label htmlFor={`${id}-direction`}>用紙の向き</label>
        <select id={`${id}-direction`} name={`${id}-direction`} value={settings.direction} onChange={(event) => onChange({ ...settings, direction: event.target.value as SizeSettings['direction'] })}>
          <option value="auto">画像に合わせる</option><option value="portrait">縦</option><option value="landscape">横</option>
        </select>
      </div>
    </>}
    {settings.mode === 'custom' && <>{number('width', '幅（mm）')}{number('height', '高さ（mm）')}</>}
    {settings.mode !== 'original' && <>{number('margin', '余白（mm）')}
      <p className="hint size-hint">画像の縦横比を保ち、余白の内側に収めます。</p>
    </>}
  </div>
}

export function Output({ name, detail, busy, ready, output, submit }: {
  name: string
  detail: string
  busy: string
  ready: boolean
  output?: { blob: Blob; name: string }
  submit: string
}) {
  const url = useObjectUrl(output?.blob)
  return <section className="card output-card" aria-label="出力">
    <div className="output-top">
      <h2>出力</h2>
      <span className="measure">{detail}</span>
    </div>
    <p className="output-name" title={name}>{name}</p>
    <button className="button primary" type="submit" disabled={Boolean(busy) || !ready}>
      {busy ? <LoaderCircle className="spinner" size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
      {busy || submit}
    </button>
    {output && url && <div className="download-ready" role="status">
      <a className="button secondary" href={url} download={output.name}>
        <Download size={17} aria-hidden="true" /> {output.name.endsWith('.zip') ? 'ZIPを保存' : 'PDFを保存'}
      </a>
    </div>}
  </section>
}
