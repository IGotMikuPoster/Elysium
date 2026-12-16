import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  FileDown,
  FileText,
  Minus,
  Plus,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  RotateCw,
  TriangleAlert,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, panel } from './common.tsx'
import { defaultPrintSettings, printRanges, type PrintSettings } from './print-model.ts'
import { PrintPreview } from './print-preview.tsx'
import { webURL, type State } from './shared.ts'

type Draft = { settings: PrintSettings; custom: boolean }
type Snapshot = { draft: Draft; file?: { token: string; bytes: Uint8Array }; error?: string }
type Output = 'save' | 'print'

function size(bytes: number) {
  return bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function usePrintPreview(id: string | undefined, draft: Draft, invalid: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  useEffect(() => {
    if (!id || invalid) return
    // PrintSession serializes native jobs. Ignore a superseded response even if
    // Chromium takes longer than the debounce interval to finish printing.
    let cancelled = false
    const timer = window.setTimeout(
      async () => {
        const settings = draft.custom ? draft.settings : { ...draft.settings, range: '' }
        const fallback = 'Could not create a PDF. Try refreshing the preview.'
        try {
          const { token, bytes, error } = await window.elysium.print(id, { type: 'preview', settings })
          if (cancelled) return
          if (token && bytes?.length) setSnapshot({ draft, file: { token, bytes } })
          else setSnapshot({ draft, error: error || fallback })
        } catch {
          if (!cancelled) setSnapshot({ draft, error: fallback })
        }
      },
      draft.settings === defaultPrintSettings ? 0 : 260,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [id, draft, invalid])
  return snapshot
}

export function PrintPanel({ state }: { state: State }) {
  const id = state.printId
  const tab = state.tabs.find((item) => item.id === state.active)!
  const origin = webURL(tab.url)?.origin
  const privateMode = state.space === 'private'
  const [draft, setDraft] = useState<Draft>({ settings: defaultPrintSettings, custom: false })
  const { settings, custom } = draft
  const [busy, setBusy] = useState<Output>()
  const [failure, setFailure] = useState('')
  const [render, setRender] = useState<{ token: string; count: number }>()
  const mounted = useRef(false)
  const badRange = custom && !printRanges(settings.range)?.length
  const badScale = !Number.isInteger(settings.scale) || settings.scale < 25 || settings.scale > 200
  const invalid = badRange || badScale
  const snapshot = usePrintPreview(id, draft, invalid)
  const token = snapshot?.file?.token
  const onCount = useCallback(
    (count: number) => {
      if (token && count > 0) setRender({ token, count })
    },
    [token],
  )
  const onError = useCallback(() => {
    if (token) setRender({ token, count: 0 })
  }, [token])
  // Compare by draft identity, including on manual refresh. No action may use
  // an old PDF, even in the frame immediately after an input change.
  const current = snapshot?.draft === draft ? snapshot : undefined
  const file = current?.file
  const count = render && render.token === file?.token ? render.count : undefined
  const ready = !!file && count !== undefined
  const problem = !id ? 'This page is no longer available.' : current?.error
  const stage = busy ? 'output' : invalid ? 'invalid' : problem ? 'error' : ready ? 'ready' : 'loading'
  const feedback = badScale
    ? 'Enter a whole number from 25 to 200.'
    : badRange
      ? 'Enter pages such as 1-3, 5.'
      : problem

  function change(values: Partial<PrintSettings>, customPages = custom) {
    setFailure('')
    setDraft({ settings: { ...settings, ...values }, custom: customPages })
  }
  function refresh() {
    setFailure('')
    setDraft({ ...draft })
  }
  async function output(type: Output) {
    if (!id || !file || !ready || busy) return
    setBusy(type)
    setFailure('')
    const fallback = type === 'save' ? 'Could not save this PDF.' : 'Could not open the print dialog.'
    try {
      const result = await window.elysium.print(id, { type, token: file.token })
      if (!mounted.current) return
      if (result.saved || result.printed) panel(null)
      else if (!result.cancelled) setFailure(result.error || fallback)
    } catch {
      setFailure(fallback)
    } finally {
      setBusy(undefined)
    }
  }

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || busy) return
      if (event.key === 'Escape') {
        event.preventDefault()
        panel(null)
      }
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!event.repeat) void output('save')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Print" className="dialog print-panel" data-state={stage}>
        <header>
          <div className="print-mark">
            <Printer />
          </div>
          <h2>Print</h2>
          <div className="print-source">
            <bdi title={tab.title}>{tab.title}</bdi>
            <small title={origin}>{origin}</small>
          </div>
          {privateMode && (
            <span className="print-private">
              <VenetianMask />
              Private
            </span>
          )}
          <div className="print-meta" role="status">
            {ready && (
              <>
                <FileText />
                {!!count && (
                  <span className="print-count">
                    {count} {count === 1 ? 'page' : 'pages'}
                  </span>
                )}
                <span>{size(file.bytes.length)}</span>
              </>
            )}
            {stage === 'loading' && 'Updating preview…'}
          </div>
          <IconButton
            title="Refresh preview"
            disabled={!!busy || invalid || stage === 'loading'}
            onClick={refresh}
          >
            <RotateCw />
          </IconButton>
          <IconButton title="Close print" disabled={!!busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>
        <div className="print-body">
          <div className="print-sheet" aria-busy={stage === 'loading'}>
            {snapshot?.file && !(render && render.token === token && render.count === 0) && (
              <div className="print-view" inert={!file || !!busy}>
                <PrintPreview bytes={snapshot.file.bytes} onCount={onCount} onError={onError} />
              </div>
            )}
            {feedback ? (
              <div className="print-message" role="alert">
                <TriangleAlert />
                <strong>{feedback}</strong>
                {problem && (
                  <button className="secondary" onClick={refresh}>
                    <RotateCw />
                    Try again
                  </button>
                )}
              </div>
            ) : count === 0 ? (
              <div className="print-message" role="alert">
                <FileText />
                <strong>Preview unavailable</strong>
                <small>You can still save the PDF.</small>
                <button className="secondary" onClick={refresh} disabled={!!busy}>
                  <RotateCw />
                  Try again
                </button>
              </div>
            ) : (
              !file && (
                <div className="print-update">
                  <span>
                    <FileText />
                    {snapshot?.file ? 'Updating preview…' : 'Preparing preview…'}
                  </span>
                </div>
              )
            )}
          </div>
          <div className="print-rail">
            <fieldset disabled={!!busy} aria-label="Print settings" className="print-options">
              <div className="print-orientation" role="group" aria-label="Orientation">
                <strong>Orientation</strong>
                <div>
                  <button
                    autoFocus
                    aria-pressed={!settings.landscape}
                    onClick={() => {
                      if (settings.landscape) change({ landscape: false })
                    }}
                  >
                    <RectangleVertical />
                    Portrait
                  </button>
                  <button
                    aria-pressed={settings.landscape}
                    onClick={() => {
                      if (!settings.landscape) change({ landscape: true })
                    }}
                  >
                    <RectangleHorizontal />
                    Landscape
                  </button>
                </div>
              </div>
              <label className="print-row">
                Paper size
                <select
                  aria-label="Paper size"
                  value={settings.paper}
                  onChange={(event) => change({ paper: event.target.value as PrintSettings['paper'] })}
                >
                  {['A4', 'Letter', 'Legal', 'A3', 'A5'].map((paper) => (
                    <option key={paper}>{paper}</option>
                  ))}
                </select>
              </label>
              <label className="print-row">
                Margins
                <select
                  aria-label="Margins"
                  value={settings.margins}
                  onChange={(event) => change({ margins: event.target.value as PrintSettings['margins'] })}
                >
                  <option value="default">Default</option>
                  <option value="none">None</option>
                  <option value="narrow">Narrow</option>
                  <option value="wide">Wide</option>
                </select>
              </label>
              <div className="print-row">
                <label htmlFor="print-scale">Scale</label>
                <div className="print-scale">
                  <IconButton
                    title="Decrease scale"
                    disabled={settings.scale <= 25}
                    onClick={() => change({ scale: Math.max(25, settings.scale - 5) })}
                  >
                    <Minus />
                  </IconButton>
                  <input
                    id="print-scale"
                    type="number"
                    min={25}
                    max={200}
                    aria-invalid={badScale}
                    value={settings.scale || ''}
                    onChange={(event) => change({ scale: Number(event.target.value) })}
                  />
                  <span>%</span>
                  <IconButton
                    title="Increase scale"
                    disabled={settings.scale >= 200}
                    onClick={() => change({ scale: Math.min(200, settings.scale + 5) })}
                  >
                    <Plus />
                  </IconButton>
                </div>
              </div>
              <div className="print-pages">
                <label className="print-row">
                  Pages
                  <select
                    aria-label="Pages"
                    value={custom ? 'custom' : 'all'}
                    onChange={(event) => change({}, event.target.value === 'custom')}
                  >
                    <option value="all">All pages</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
                {custom && (
                  <input
                    autoFocus
                    aria-label="Page range"
                    aria-invalid={badRange}
                    className="field"
                    placeholder="1-3, 5"
                    value={settings.range}
                    maxLength={160}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => change({ range: event.target.value })}
                  />
                )}
              </div>
              <div className="print-switches">
                <label className="line">
                  Background graphics
                  <input
                    type="checkbox"
                    checked={settings.background}
                    onChange={(event) => change({ background: event.target.checked })}
                  />
                </label>
                <label className="line">
                  Page numbers <small>PDF only</small>
                  <input
                    type="checkbox"
                    aria-label="Page numbers"
                    checked={settings.numbers}
                    onChange={(event) => change({ numbers: event.target.checked })}
                  />
                </label>
                {settings.numbers && ['none', 'narrow'].includes(settings.margins) && (
                  <small>Page numbers add a bottom margin.</small>
                )}
              </div>
            </fieldset>
            <div className="print-actions">
              {failure && (
                <small className="warning" role="alert">
                  {failure}
                </small>
              )}
              {privateMode && (
                <small className="print-notice">Saved PDFs stay on disk after Private ends.</small>
              )}
              <small>Print uses the live page. Layout may vary.</small>
              <div>
                <button
                  className="secondary"
                  disabled={!ready || !!busy}
                  onClick={() => void output('print')}
                  title="Open the system print dialog"
                >
                  <Printer />
                  Print…
                </button>
                <button
                  className="primary"
                  disabled={!ready || !!busy}
                  onClick={() => void output('save')}
                  title="Save PDF (Ctrl + S)"
                >
                  <FileDown />
                  Save PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
