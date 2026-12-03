import { Download, FilePlus2, ImagePlus, LoaderCircle } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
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
  const imageInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const button = pdfOnly ? (hasFiles ? 'PDFを入れ替え' : 'PDFを選ぶ') : (hasFiles ? 'ファイルを追加' : 'ファイルを選ぶ')
  const loading = disabled && !hasFiles

  function readSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length) onFiles(files)
  }

  return <div className={`drop-area ${dragging ? 'dragging' : ''}`}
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
      multiple={!pdfOnly} disabled={disabled} hidden onChange={readSelection} />
    {!pdfOnly && <input ref={imageInput} type="file" name="images" aria-label="結合する画像を選択"
      accept="image/jpeg,image/png" multiple disabled={disabled} hidden onChange={readSelection} />}
    <div className="picker-actions">
      {!pdfOnly && <button type="button" className="button secondary" disabled={disabled} onClick={() => imageInput.current?.click()}>
        <ImagePlus size={17} aria-hidden="true" /> 画像を選ぶ
      </button>}
      <button type="button" className="button secondary" disabled={disabled} onClick={() => input.current?.click()}>
        {loading
          ? <LoaderCircle className="spinner" size={17} aria-hidden="true" />
          : <FilePlus2 size={17} aria-hidden="true" />}
        <span aria-live="polite">{loading ? '読み込み中…' : button}</span>
      </button>
    </div>
    {!pdfOnly && <span className="formats">PDF / JPEG / PNG</span>}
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
    {settings.mode === 'original' && number('ppi', '解像度（ppi）')}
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
    {settings.mode !== 'original' && number('margin', '余白（mm）')}
  </div>
}

export function Output({ name, detail, busy, output, submit }: {
  name: string
  detail: string
  busy: string
  output?: { blob: Blob; name: string }
  submit: string
}) {
  const url = useObjectUrl(output?.blob)
  return <section className="card output-card" aria-label="出力">
    <div className="output-summary">
      <p className="output-name" title={name}>{name}</p>
      <span className="measure">{detail}</span>
    </div>
    <button className="button primary" type="submit" disabled={Boolean(busy)}>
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
