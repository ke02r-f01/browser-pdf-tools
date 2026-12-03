import { ArrowDown, ArrowUp, FileImage, FileText, Layers, LockKeyhole, Plus, Ruler, Scissors, X } from 'lucide-react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FilePicker, Output, SizeFields, useJob } from './controls'
import { baseName, defaultSize, imageLayout, pageIndices } from './model'
import type { SizeSettings, Source } from './model'
import { runPdf } from './pdf-client'
import type { MergeInput } from './pdf-client'
import { mm, Preview } from './preview'
import './styles.css'

type PdfSource = Extract<Source, { kind: 'pdf' }>
type SplitMode = 'extract' | 'ranges' | 'each'

async function inspect(file: File, pdfOnly = false): Promise<Source> {
  return { file, id: crypto.randomUUID(), ...await runPdf({ type: 'inspect', file, pdfOnly }) }
}

function ErrorList({ job }: { job: ReturnType<typeof useJob> }) {
  if (!job.errors.length) return null
  return <div className="errors" ref={job.errorBox} role="alert" tabIndex={-1}>
    {job.errors.map((error, index) => <p key={index}>{error}</p>)}
  </div>
}

function PdfNote({ forms }: { forms: boolean }) {
  return <p className="hint pdf-note">
    {forms ? 'このPDFにはフォームが含まれます。入力内容・フォームの保持には対応していません。' : '電子署名・入力フォーム・しおりの保持には対応していません。'}
  </p>
}

function Merge({ active }: { active: boolean }) {
  const job = useJob()
  const [sources, setSources] = useState<Source[]>([])
  const [settings, setSettings] = useState(defaultSize)
  const [overrides, setOverrides] = useState<Record<string, SizeSettings>>({})
  const [editing, setEditing] = useState<string>()
  const [page, setPage] = useState(1)
  const [name, setName] = useState('結合ファイル')
  const pageCount = (source: Source) => source.kind === 'pdf' ? source.pages : 1
  const total = sources.reduce((sum, source) => sum + pageCount(source), 0)
  const current = Math.min(Math.max(total, 1), page)
  let sourcePage = current
  const selected = sources.find((source) => {
    if (sourcePage <= pageCount(source)) return true
    sourcePage -= pageCount(source)
    return false
  })
  const outputName = `${baseName(name, '結合ファイル')}.pdf`

  function previewFile(index: number) {
    setPage(sources.slice(0, index).reduce((sum, file) => sum + pageCount(file), 0) + 1)
  }

  function add(files: File[]) {
    void job.run('ファイルを確認中…', async () => {
      const accepted: Source[] = []
      const rejected: string[] = []
      for (const file of files) {
        try {
          accepted.push(await inspect(file))
        } catch (error) {
          rejected.push(error instanceof Error ? error.message : `「${file.name}」を読み込めませんでした。`)
        }
      }
      if (accepted.length) {
        job.clear()
        setSources([...sources, ...accepted])
        if (!sources.length) setPage(1)
      }
      if (rejected.length) job.showErrors(rejected)
    })
  }

  function changeSize(value: SizeSettings, id?: string) {
    job.clear()
    if (id) setOverrides({ ...overrides, [id]: value })
    else setSettings(value)
  }

  function move(index: number, step: number) {
    const next = [...sources]
    const [source] = next.splice(index, 1)
    next.splice(index + step, 0, source)
    job.clear()
    setSources(next)
    setPage(next.slice(0, index + step).reduce((sum, file) => sum + pageCount(file), 0) + 1)
  }

  function remove(id: string) {
    job.clear()
    setSources(sources.filter((source) => source.id !== id))
    const next = { ...overrides }
    delete next[id]
    setOverrides(next)
    if (editing === id) setEditing(undefined)
  }

  function exportPdf() {
    void job.run('PDFを作成中…', async () => {
      const inputs = sources.map((source): MergeInput => {
        if (source.kind === 'pdf') return { file: source.file, kind: source.kind }
        const size = overrides[source.id] ?? settings
        try {
          imageLayout(size, source.width, source.height)
        } catch (error) {
          throw new Error(`「${source.file.name}」 ${(error as Error).message}`)
        }
        return { file: source.file, kind: source.kind, size }
      })
      const blob = await runPdf({ type: 'merge', inputs })
      job.setOutput({ blob, name: outputName })
    })
  }

  return <form className="workspace" aria-labelledby="merge-heading" method="post" noValidate onSubmit={(event) => { event.preventDefault(); if (sources.length) exportPdf() }}>
    <div className="work-column">
      <section className="card work-card">
        <div className="section-top">
          <div><h2 id="merge-heading">結合するファイル</h2><p className="hint">上から順に、1つのPDFにまとめます。</p></div>
          {!!sources.length && <span className="count">{sources.length} ファイル</span>}
        </div>
        <ErrorList job={job} />
        <FilePicker hasFiles={sources.length > 0} disabled={Boolean(job.busy)} onFiles={add} />
        {!!sources.length && <ol className="file-list">
          {sources.map((source, index) => {
            let info = source.kind === 'pdf' ? `PDF / ${source.pages} ページ` : `${source.width} × ${source.height} px`
            if (source.kind !== 'pdf') {
              try {
                const layout = imageLayout(overrides[source.id] ?? settings, source.width, source.height)
                info += ` / ${mm(layout.width, layout.height)}`
              } catch {
                info += ' / 寸法の確認が必要'
              }
            }
            return <li className="file-item" key={source.id}>
              <div className={`file-row ${selected?.id === source.id ? 'is-previewed' : ''}`}>
                <button type="button" className="file-label" aria-label={`${source.file.name}をプレビュー`}
                  onClick={() => previewFile(index)}>
                  <span className="file-icon">{source.kind === 'pdf' ? <FileText size={19} /> : <FileImage size={19} />}</span>
                  <span><strong>{source.file.name}</strong><small>{info}</small></span>
                </button>
                <div className="file-actions">
                  {source.kind !== 'pdf' && <button type="button" className={`icon-button ${overrides[source.id] ? 'custom-size' : ''}`}
                    title="画像ごとの設定" aria-label={`${source.file.name}のサイズ設定`} aria-expanded={editing === source.id}
                    aria-controls={`settings-${source.id}`}
                    onClick={() => {
                      setEditing(editing === source.id ? undefined : source.id)
                      previewFile(index)
                    }} disabled={Boolean(job.busy)}><Ruler size={17} /></button>}
                  <button type="button" className="icon-button" title="上へ移動" aria-label={`${source.file.name}を上へ移動`} disabled={index === 0 || Boolean(job.busy)} onClick={() => move(index, -1)}><ArrowUp size={17} /></button>
                  <button type="button" className="icon-button" title="下へ移動" aria-label={`${source.file.name}を下へ移動`} disabled={index === sources.length - 1 || Boolean(job.busy)} onClick={() => move(index, 1)}><ArrowDown size={17} /></button>
                  <button type="button" className="icon-button remove" title="削除" aria-label={`${source.file.name}を削除`} disabled={Boolean(job.busy)} onClick={() => remove(source.id)}><X size={17} /></button>
                </div>
              </div>
              {source.kind !== 'pdf' && <fieldset className="inline-settings" id={`settings-${source.id}`} hidden={editing !== source.id} disabled={editing !== source.id || Boolean(job.busy)}>
                <legend>この画像のページ設定</legend>
                <SizeFields settings={overrides[source.id] ?? settings} onChange={(value) => changeSize(value, source.id)} />
                {overrides[source.id] && <button type="button" className="text-button" onClick={() => {
                  const next = { ...overrides }
                  delete next[source.id]
                  setOverrides(next)
                  job.clear()
                }}>共通設定に戻す</button>}
              </fieldset>}
            </li>
          })}
        </ol>}
        {sources.some((source) => source.kind === 'pdf') && <PdfNote forms={sources.some((source) => source.kind === 'pdf' && source.hasForms)} />}
      </section>
      <section className="card work-card settings-card">
        <fieldset disabled={Boolean(job.busy)}>
          <legend><Ruler size={19} aria-hidden="true" /> 画像のページ設定</legend>
          <p className="hint">すべての画像に適用します。画像ごとの設定で上書きできます。</p>
          <SizeFields settings={settings} onChange={changeSize} />
        </fieldset>
        <label className="field filename-field"><span>出力ファイル名</span>
          <input name="filename" value={name} maxLength={160} disabled={Boolean(job.busy)} onChange={(event) => { setName(event.target.value); job.clear() }} />
        </label>
      </section>
    </div>
    <div className="side-column">
      {active && <Preview source={selected} settings={selected ? overrides[selected.id] ?? settings : settings} sourcePage={sourcePage} current={current} total={total} onPage={setPage} />}
      <Output name={outputName} detail={`${total} ページ`} ready={total > 0} busy={job.busy} output={job.output} submit="PDFを作成" />
    </div>
  </form>
}

const splitModes: { mode: SplitMode; label: string }[] = [
  { mode: 'extract', label: 'ページを抽出' },
  { mode: 'ranges', label: '範囲ごとに分割' },
  { mode: 'each', label: '1ページずつ分割' },
]

function Split({ active }: { active: boolean }) {
  const job = useJob()
  const [source, setSource] = useState<PdfSource>()
  const [mode, setMode] = useState<SplitMode>('extract')
  const [extract, setExtract] = useState('')
  const [ranges, setRanges] = useState([{ id: 1, value: '' }, { id: 2, value: '' }])
  const [name, setName] = useState('')
  const [page, setPage] = useState(1)
  const total = source?.pages ?? 0
  const prefix = baseName(name, source ? `${baseName(source.file.name, 'ファイル')}-${mode === 'extract' ? '抽出' : '分割'}` : '出力ファイル')
  const count = mode === 'extract' ? 1 : mode === 'ranges' ? ranges.length : total
  const outputName = `${prefix}.${count > 1 ? 'zip' : 'pdf'}`
  let extractCount: number | undefined
  if (total && mode === 'extract' && extract.trim()) {
    try { extractCount = pageIndices(extract, total).length } catch { /* Validated when writing. */ }
  }

  function add(files: File[]) {
    if (files.length !== 1) {
      job.showErrors(['分割するPDFを1ファイルだけ選んでください。'])
      return
    }
    void job.run('PDFを確認中…', async () => {
      const result = await inspect(files[0], true)
      if (result.kind !== 'pdf') return
      job.clear()
      setSource(result)
      setPage(1)
    })
  }

  function exportPdf() {
    if (!source) return
    void job.run('PDFを作成中…', async () => {
      let groups: number[][]
      if (mode === 'extract') groups = [pageIndices(extract, total)]
      else if (mode === 'each') groups = Array.from({ length: total }, (_, index) => [index])
      else groups = ranges.map((range, index) => {
        try {
          return pageIndices(range.value, total)
        } catch (error) {
          throw new Error(`範囲 ${index + 1} ${(error as Error).message}`)
        }
      })
      const blob = await runPdf({ type: 'split', file: source.file, groups, name: prefix })
      job.setOutput({ blob, name: outputName })
    })
  }

  return <form className="workspace" aria-labelledby="split-heading" method="post" noValidate onSubmit={(event) => { event.preventDefault(); exportPdf() }}>
    <div className="work-column">
      <section className="card work-card">
        <div className="section-top">
          <div><h2 id="split-heading">分割するPDF</h2><p className="hint">1つのPDFから必要なページを取り出します。</p></div>
        </div>
        <ErrorList job={job} />
        <FilePicker pdfOnly hasFiles={Boolean(source)} disabled={Boolean(job.busy)} onFiles={add} />
        {source && <>
          <div className="file-row split-source">
            <div className="file-label">
              <span className="file-icon"><FileText size={19} /></span>
              <span><strong>{source.file.name}</strong><small>{total} ページ</small></span>
            </div>
            <button className="icon-button remove" type="button" aria-label="分割するPDFを削除" disabled={Boolean(job.busy)} onClick={() => { setSource(undefined); setPage(1); job.clear() }}><X size={17} /></button>
          </div>
          <PdfNote forms={source.hasForms} />
        </>}
      </section>
      <section className="card work-card settings-card">
        <fieldset disabled={Boolean(job.busy)}>
          <legend><Scissors size={19} aria-hidden="true" /> 分割方法</legend>
          <div className="split-modes">
            {splitModes.map((option) => <label key={option.mode} className={mode === option.mode ? 'selected-mode' : ''}>
              <input type="radio" name="split-mode" value={option.mode} checked={mode === option.mode} onChange={() => { setMode(option.mode); job.clear() }} />
              {option.label}
            </label>)}
          </div>
          {mode === 'extract' && <label className="field range-field">
            <span>取り出すページ</span>
            <input name="extract-pages" placeholder="1, 3-5, 8" autoComplete="off" spellCheck={false} aria-describedby="extract-hint"
              value={extract} onChange={(event) => { setExtract(event.target.value); job.clear() }} />
            <small id="extract-hint" className="hint">例の「1, 3-5, 8」は5ページを1つのPDFにまとめます。</small>
          </label>}
          {mode === 'ranges' && <div className="range-field">
            <p className="hint" id="ranges-hint">各範囲が別々のPDFになります。例は「1-3」と「4-8」です。</p>
            {ranges.map((range, index) => <div key={range.id} className="range-row">
              <label className="field"><span>範囲 {index + 1}</span>
                <input name={`range-${range.id}`} aria-describedby="ranges-hint" autoComplete="off" spellCheck={false}
                  value={range.value} onChange={(event) => {
                    setRanges(ranges.map((item) => item.id === range.id ? { ...item, value: event.target.value } : item))
                    job.clear()
                  }} />
              </label>
              <button type="button" className="icon-button remove" aria-label={`範囲 ${index + 1}を削除`} disabled={ranges.length === 1}
                onClick={() => { setRanges(ranges.filter((item) => item.id !== range.id)); job.clear() }}><X size={17} /></button>
            </div>)}
            <button type="button" className="button secondary add-range" onClick={() => {
              setRanges([...ranges, { id: Math.max(...ranges.map((range) => range.id)) + 1, value: '' }])
              job.clear()
            }}><Plus size={17} aria-hidden="true" /> 範囲を追加</button>
          </div>}
          {mode === 'each' && <p className="hint range-field">すべてのページを1ページずつのPDFに分けます。複数のPDFはZIPにまとめます。</p>}
        </fieldset>
        <label className="field filename-field"><span>出力ファイル名</span>
          <input name="split-filename" value={name} placeholder={prefix} maxLength={160} disabled={Boolean(job.busy)} onChange={(event) => { setName(event.target.value); job.clear() }} />
        </label>
      </section>
    </div>
    <div className="side-column">
      {active && <Preview source={source} settings={defaultSize} sourcePage={page} current={page} total={total} onPage={setPage} />}
      <Output name={outputName} detail={total ? (extractCount !== undefined ? `${extractCount} ページ / 1 PDF` : `${count} PDF`) : '出力待ち'} ready={Boolean(source)}
        busy={job.busy} output={job.output} submit={mode === 'extract' ? 'PDFを作成' : '分割ファイルを作成'} />
    </div>
  </form>
}

function App() {
  const [tool, setTool] = useState<'merge' | 'split'>('merge')
  return <>
    <header className="site-header"><div className="shell header-inner">
      <div className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} width="39" height="39" alt="" /><span>PDF工房</span></div>
      <div className="privacy"><LockKeyhole size={15} aria-hidden="true" /> ブラウザ内で処理</div>
    </div></header>
    <main className="shell main">
      <div className="intro">
        <h1>画像とPDFを、<wbr />ひとつに。</h1>
        <p>PDFの結合・分割と、画像のPDF化。ファイルは端末の外に送信されません。</p>
      </div>
      <nav className="tools" aria-label="PDFの操作">
        <button type="button" aria-pressed={tool === 'merge'} aria-controls="merge" onClick={() => setTool('merge')}><Layers size={18} aria-hidden="true" /> 結合・PDF化</button>
        <button type="button" aria-pressed={tool === 'split'} aria-controls="split" onClick={() => setTool('split')}><Scissors size={18} aria-hidden="true" /> 分割・抽出</button>
      </nav>
      <div id="merge" hidden={tool !== 'merge'}><Merge active={tool === 'merge'} /></div>
      <div id="split" hidden={tool !== 'split'}><Split active={tool === 'split'} /></div>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
