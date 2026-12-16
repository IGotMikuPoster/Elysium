import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  Camera,
  Copy,
  Crop,
  Download,
  FileImage,
  Frame,
  Maximize,
  Monitor,
  RectangleVertical,
  RotateCcw,
  RotateCw,
  Scan,
  Square,
  TriangleAlert,
  Undo2,
  VenetianMask,
  X,
} from 'lucide-react'
import { IconButton, panel } from './common.tsx'
import { webURL, type State } from './shared.ts'
import {
  captureSize,
  dragRect,
  validEdits,
  type CaptureEdits,
  type CaptureMode,
  type Rect,
} from './capture-model.ts'

type Tool = 'crop' | 'redact'
type Capture = { token: string; bitmap: ImageBitmap }
type Request = { mode: CaptureMode }
type Point = { x: number; y: number }
type Drag = { pointer: number; start: Point; rect?: Rect }
const empty: CaptureEdits = { redactions: [] }

function useCapture(id: string | undefined, request: Request) {
  const [snapshot, setSnapshot] = useState<{ request: Request; file?: Capture; error?: string }>()
  useEffect(() => {
    if (!id) return
    let stale = false
    let bitmap: ImageBitmap | undefined
    async function load(id: string) {
      const fallback = 'Could not load this capture. Try refreshing the preview.'
      try {
        const { error, token, bytes, width, height } = await window.elysium.capture(id, {
          type: 'preview',
          mode: request.mode,
        })
        if (stale) return
        if (!token || !bytes?.length || !captureSize(width, height)) {
          setSnapshot({ request, error: error || fallback })
          return
        }
        bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
        if (stale) {
          bitmap.close()
          return
        }
        if (bitmap.width !== width || bitmap.height !== height) {
          bitmap.close()
          setSnapshot({ request, error: fallback })
          return
        }
        setSnapshot({ request, file: { token, bitmap } })
      } catch {
        if (!stale) setSnapshot({ request, error: fallback })
      }
    }
    void load(id)
    return () => {
      stale = true
      bitmap?.close()
    }
  }, [id, request])
  return snapshot?.request === request ? snapshot : undefined
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className="bm-dialog capture-dialog"
      ref={ref}
      onCancel={close}
      aria-labelledby="capture-dialog-title"
    >
      <h2 id="capture-dialog-title">{title}</h2>
      {children}
    </dialog>
  )
}

// All geometry, including the numeric editor, stays relative to the original PNG.
function Coordinates({
  tool,
  bitmap,
  crop,
  close,
  apply,
}: {
  tool: Tool
  bitmap: ImageBitmap
  crop?: Rect
  close: () => void
  apply: (rect: Rect) => void
}) {
  const { width, height } = bitmap
  const labels = { x: 'Left', y: 'Top', width: 'Width', height: 'Height' }
  const initial = tool === 'crop' && crop ? crop : { x: 0, y: 0, width, height }
  const [rect, setRect] = useState<Rect>(initial)
  const valid = validEdits({ crop: rect, redactions: [] }, width, height)
  return (
    <Modal title={tool === 'crop' ? 'Crop by pixels' : 'Redact by pixels'} close={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) apply(rect)
        }}
      >
        <p>
          Measure from the top left of the original {width} × {height} px image.
        </p>
        <div className="capture-fields">
          {(Object.keys(labels) as (keyof Rect)[]).map((field) => (
            <label key={field}>
              {labels[field]}
              <input
                type="number"
                min={field === 'width' || field === 'height' ? 1 : 0}
                max={field === 'x' || field === 'width' ? width : height}
                value={Number.isFinite(rect[field]) ? rect[field] : ''}
                onChange={(event) => setRect({ ...rect, [field]: event.target.valueAsNumber })}
                required
              />
            </label>
          ))}
        </div>
        {!valid && (
          <small className="warning" role="alert">
            Use whole pixels inside the image.
          </small>
        )}
        <div className="line">
          <button className="secondary" type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={!valid}>
            {tool === 'crop' ? 'Apply crop' : 'Add redaction'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function relative(rect: Rect, image: ImageBitmap) {
  return {
    left: (rect.x * 100) / image.width + '%',
    top: (rect.y * 100) / image.height + '%',
    width: (rect.width * 100) / image.width + '%',
    height: (rect.height * 100) / image.height + '%',
  }
}

function Canvas({
  file,
  failed,
  fit,
  edits,
  drag,
  setDrag,
  apply,
  enabled,
}: {
  file: Capture
  failed: (token: string) => void
  fit: boolean
  edits: CaptureEdits
  drag?: Drag
  setDrag: (value?: Drag) => void
  apply: (rect: Rect) => void
  enabled: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { bitmap, token } = file
  const { width, height } = bitmap
  useLayoutEffect(() => {
    const surface = canvas.current!
    const lost = () => failed(token)
    surface.addEventListener('contextlost', lost)
    try {
      const context = surface.getContext('2d')
      if (context) context.drawImage(bitmap, 0, 0)
      else lost()
    } catch {
      lost()
    }
    return () => surface.removeEventListener('contextlost', lost)
  }, [bitmap, token, failed])

  function point(event: PointerEvent<HTMLDivElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - bounds.left) * width) / bounds.width,
      y: ((event.clientY - bounds.top) * height) / bounds.height,
    }
  }
  function update(event: PointerEvent<HTMLDivElement>, done: boolean) {
    if (!drag || drag.pointer !== event.pointerId) return
    const rect = dragRect(drag.start, point(event), width, height)
    if (!done) return setDrag({ ...drag, rect })
    setDrag()
    if (rect) apply(rect)
  }
  return (
    <div
      className="capture-image"
      aria-label="Captured page"
      role="img"
      aria-disabled={!enabled}
      style={{
        aspectRatio: width + '/' + height,
        width: fit ? 'min(' + width + 'px, 100cqw, ' + (width / height) * 100 + 'cqh)' : width,
      }}
      onPointerDown={(event) => {
        if (!enabled || drag || !event.isPrimary || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrag({ pointer: event.pointerId, start: point(event) })
      }}
      onPointerMove={(event) => update(event, false)}
      onPointerUp={(event) => update(event, true)}
      onLostPointerCapture={(event) => {
        if (event.pointerId === drag?.pointer) setDrag()
      }}
    >
      <canvas ref={canvas} width={width} height={height} />
      {edits.redactions.map((area, index) => (
        <div key={index} className="capture-redaction" style={relative(area, bitmap)} />
      ))}
      {edits.crop && <div className="capture-crop" style={relative(edits.crop, bitmap)} />}
    </div>
  )
}

function withRect(edits: CaptureEdits, tool: Tool, area: Rect): CaptureEdits {
  return tool === 'crop' ? { ...edits, crop: area } : { ...edits, redactions: [...edits.redactions, area] }
}

export function CapturePanel({ state }: { state: State }) {
  const id = state.captureId
  const tab = state.tabs.find((item) => item.id === state.active)!
  const origin = webURL(tab.url)?.origin
  const isPrivate = state.space === 'private'
  const [request, setRequest] = useState<Request>({ mode: 'visible' })
  const [pending, setPending] = useState<Request>()
  const [tool, setTool] = useState<Tool>('crop')
  const [history, setHistory] = useState<CaptureEdits[]>([empty])
  const [drag, setDrag] = useState<Drag>()
  const [precision, setPrecision] = useState(false)
  const [fit, setFit] = useState(true)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [unavailable, setUnavailable] = useState<string>()
  const mounted = useRef(false)
  const current = useCapture(id, request)
  const lost = !!current?.file && current.file.token === unavailable
  const file = lost ? undefined : current?.file
  const error = !id
    ? 'This page is no longer available.'
    : lost
      ? 'The preview could not be displayed. Try again.'
      : current?.error
  const edits = history.at(-1)!
  const preview = drag?.rect ? withRect(edits, tool, drag.rect) : edits
  const size = preview.crop ?? file?.bitmap
  const masks = preview.redactions.length
  const limit = tool === 'redact' && edits.redactions.length >= 50
  const stage = busy ? 'output' : error ? 'error' : file ? 'ready' : 'loading'
  const disabled = !file || busy || !!drag

  useLayoutEffect(() => {
    if (lost) {
      setDrag(undefined)
      setPrecision(false)
    }
  }, [lost])

  function remember(next: CaptureEdits) {
    setFailure('')
    setHistory((previous) => [...previous.slice(-99), next])
  }
  function apply(rect: Rect) {
    if (limit) return
    remember(withRect(edits, tool, rect))
    setPrecision(false)
  }
  function undo() {
    // Keep the oldest retained state intact. Undoing a long series of crops
    // must not erase older redactions that fell outside the history limit.
    if (history.length <= 1) return
    setFailure('')
    setHistory((previous) => (previous.length > 1 ? previous.slice(0, -1) : previous))
  }
  function recapture(mode: CaptureMode, confirmed = false) {
    if (!confirmed && (edits.crop || edits.redactions.length)) {
      setPending({ mode })
      return
    }
    setPending(undefined)
    setHistory([empty])
    setTool('crop')
    setFit(true)
    setFailure('')
    setRequest({ mode })
  }
  async function output(type: 'save' | 'copy') {
    if (!id || !file || disabled || pending || precision) return
    setBusy(true)
    setFailure('')
    const fallback = type === 'save' ? 'Could not save this image.' : 'Could not copy this image.'
    try {
      const result = await window.elysium.capture(id, { type, token: file.token, edits })
      if (!mounted.current) return
      if (result.copied || result.saved) panel(null)
      else if (!result.cancelled) setFailure(result.error || fallback)
    } catch {
      if (mounted.current) setFailure(fallback)
    } finally {
      if (mounted.current) setBusy(false)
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
      if (event.defaultPrevented || event.isComposing || precision || pending || busy) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (drag) setDrag(undefined)
        else panel(null)
        return
      }
      if (!event.ctrlKey || event.altKey) return
      const action = event.key.toLowerCase()
      if (['=', '+', '-', '0'].includes(action)) {
        event.preventDefault()
        if (!disabled) setFit(action === '-' || action === '0')
        return
      }
      if (event.shiftKey || !['s', 'c', 'z'].includes(action)) return
      event.preventDefault()
      if (event.repeat || disabled) return
      if (action === 'z') undo()
      else void output(action === 's' ? 'save' : 'copy')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return (
    <div
      className="shade"
      onMouseDown={(event) => {
        if (!busy && !pending && !precision && event.target === event.currentTarget) panel(null)
      }}
    >
      <section role="dialog" aria-label="Page capture" className="dialog capture-panel" data-state={stage}>
        <header>
          <div className="capture-mark">
            <Camera />
          </div>
          <h2>Page capture</h2>
          <div className="capture-source">
            <bdi title={tab.title}>{tab.title}</bdi>
            <small title={origin}>{origin}</small>
          </div>
          {isPrivate && (
            <span className="capture-private">
              <VenetianMask />
              Private
            </span>
          )}
          <IconButton
            title="Refresh preview"
            onClick={() => recapture(request.mode)}
            disabled={busy || !!drag || stage === 'loading'}
          >
            <RotateCw />
          </IconButton>
          <IconButton title="Close page capture" disabled={busy} onClick={() => panel(null)}>
            <X />
          </IconButton>
        </header>

        <div className="capture-body">
          <div className="capture-stage">
            <div
              className="capture-view"
              aria-busy={stage === 'loading'}
              tabIndex={0}
              role="region"
              aria-label="Image preview"
            >
              {file ? (
                <Canvas
                  file={file}
                  failed={setUnavailable}
                  fit={fit}
                  edits={preview}
                  drag={drag}
                  setDrag={setDrag}
                  apply={apply}
                  enabled={!limit && !busy}
                />
              ) : error ? (
                <div className="capture-message" role="alert">
                  <TriangleAlert />
                  <strong>{error}</strong>
                  <button className="secondary" onClick={() => recapture(request.mode)}>
                    <RotateCw />
                    Try again
                  </button>
                </div>
              ) : (
                <div className="capture-message" role="status">
                  <Camera />
                  <strong>Capturing {request.mode === 'full' ? 'the full page' : 'the visible area'}…</strong>
                </div>
              )}
            </div>
            <div className="capture-status">
              {file && (
                <span>
                  <Frame />
                  {file.bitmap.width} × {file.bitmap.height} px
                </span>
              )}
              <div className="capture-toggle" role="group" aria-label="Preview zoom">
                <button
                  title="Fit preview (Ctrl + 0)"
                  aria-pressed={fit}
                  disabled={disabled}
                  onClick={() => setFit(true)}
                >
                  <Maximize />
                  Fit
                </button>
                <button
                  title="Actual size (Ctrl + Plus)"
                  aria-pressed={!fit}
                  disabled={disabled}
                  onClick={() => setFit(false)}
                >
                  100%
                </button>
              </div>
            </div>
          </div>

          <aside>
            <div className="capture-settings">
              <strong>Capture area</strong>
              <div className="capture-toggle" role="group" aria-label="Capture area">
                <button
                  autoFocus
                  aria-pressed={request.mode === 'visible'}
                  disabled={!!drag || busy}
                  onClick={() => request.mode !== 'visible' && recapture('visible')}
                >
                  <Monitor />
                  Visible area
                </button>
                <button
                  aria-pressed={request.mode === 'full'}
                  disabled={!!drag || busy}
                  onClick={() => request.mode !== 'full' && recapture('full')}
                >
                  <RectangleVertical />
                  Full page
                </button>
              </div>
              <div className="capture-tools">
                <strong>Edit image</strong>
                <IconButton
                  title="Undo"
                  aria-keyshortcuts="Control+z"
                  disabled={disabled || history.length <= 1}
                  onClick={undo}
                >
                  <Undo2 />
                </IconButton>
                <IconButton
                  title="Reset edits"
                  disabled={disabled || (!edits.crop && !edits.redactions.length)}
                  onClick={() => remember(empty)}
                >
                  <RotateCcw />
                </IconButton>
              </div>
              <div className="capture-toggle" role="group" aria-label="Editing tool">
                <button aria-pressed={tool === 'crop'} disabled={disabled} onClick={() => setTool('crop')}>
                  <Crop />
                  Crop
                </button>
                <button
                  aria-pressed={tool === 'redact'}
                  disabled={disabled}
                  onClick={() => setTool('redact')}
                >
                  <Square fill="currentColor" />
                  Redact
                </button>
              </div>
              <small role="status">
                {limit
                  ? 'Reached 50 redactions. Undo one to add another.'
                  : tool === 'crop'
                    ? 'Drag to select the area to keep. Drag again to replace the crop.'
                    : 'Drag over details to cover them with solid black in the exported image.'}
              </small>
              <button className="secondary" disabled={disabled || limit} onClick={() => setPrecision(true)}>
                <Scan />
                Set coordinates
              </button>
              {edits.crop && (
                <button
                  className="capture-clear"
                  disabled={disabled}
                  onClick={() => remember({ redactions: edits.redactions })}
                >
                  <X />
                  Clear crop
                </button>
              )}
            </div>

            <div className="capture-actions">
              {failure && (
                <small className="warning" role="alert">
                  {failure}
                </small>
              )}
              {size && (
                <div className="capture-details">
                  <FileImage />
                  <span>
                    <strong className="capture-size">
                      {size.width} × {size.height} px
                    </strong>
                    {masks > 0 && (
                      <small>
                        {masks} {masks === 1 ? 'redaction' : 'redactions'}
                      </small>
                    )}
                  </span>
                  <b>PNG</b>
                </div>
              )}
              {isPrivate && <small>Saved and copied images can remain after Private ends.</small>}
              <div className="capture-output">
                <button
                  className="secondary"
                  title="Copy image (Ctrl + C)"
                  onClick={() => void output('copy')}
                  disabled={disabled}
                >
                  <Copy />
                  Copy image
                </button>
                <button
                  className="primary"
                  title="Save PNG (Ctrl + S)"
                  onClick={() => void output('save')}
                  disabled={disabled}
                >
                  <Download />
                  Save PNG
                </button>
              </div>
            </div>
          </aside>
        </div>

        {pending && (
          <Modal title="Discard edits?" close={() => setPending(undefined)}>
            <p>A new capture will replace this image, including its crop and redactions.</p>
            <div className="line">
              <button className="secondary" onClick={() => setPending(undefined)}>
                Cancel
              </button>
              <button className="danger" onClick={() => recapture(pending.mode, true)}>
                Discard edits
              </button>
            </div>
          </Modal>
        )}
        {precision && file && (
          <Coordinates
            tool={tool}
            crop={edits.crop}
            bitmap={file.bitmap}
            close={() => setPrecision(false)}
            apply={apply}
          />
        )}
      </section>
    </div>
  )
}
