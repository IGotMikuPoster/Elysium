import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus, Scan, LoaderCircle } from 'lucide-react'
import { IconButton } from './common.tsx'

type Props = { bytes: Uint8Array; onCount: (count: number) => void; onError: () => void }
const steps = [50, 75, 100, 125, 150, 175, 200, 250, 300, 400]
const fit = steps.indexOf(100)

export function PrintPreview({ bytes, onCount, onError }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(fit)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [shown, setShown] = useState(0)
  const [entry, setEntry] = useState('1')
  const port = useRef<MessagePort>(undefined)
  const [image, setImage] = useState<ImageBitmap>()
  const ratio = image ? image.width / image.height : 0
  const request = useRef(1)

  useLayoutEffect(() => {
    const target = box.current!
    const observer = new ResizeObserver(([event]) => {
      const { width, height } = event.contentRect
      setSize({ width, height })
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    // Replace the sandbox for each new document. Only the private channel can return
    // a page image, and its messages never initiate browser or file operations.
    const host = box.current!
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts')
    frame.hidden = true
    frame.title = 'PDF renderer'
    frame.src = 'elysium://shell/print-frame.html'
    const { port1, port2 } = new MessageChannel()
    let total = 0
    let disposed = false
    const fail = () => {
      if (!disposed) onError()
    }
    const timer = window.setTimeout(fail, 20000)
    port.current = port1
    request.current = 1
    setPage(1)
    setEntry('1')
    setShown(0)
    setCount(0)
    frame.onload = () => {
      if (disposed || !frame.contentWindow) return
      // An opaque sandbox has no target origin. Send once to this frame's WindowProxy.
      frame.onload = null
      const copy = bytes.slice()
      frame.contentWindow.postMessage(copy, '*', [port2, copy.buffer])
    }
    port1.onmessageerror = fail
    port1.onmessage = ({ data }) => {
      if (disposed) return
      if (data?.error) return fail()
      if (!total && Number.isSafeInteger(data?.count) && data.count > 0 && data.count <= 100000) {
        total = data.count
        port1.postMessage(1)
        return
      }
      const bitmap = data?.bitmap
      if (
        !total ||
        !(bitmap instanceof ImageBitmap) ||
        bitmap.width > 2500 ||
        bitmap.height > 2500 ||
        !bitmap.width ||
        !bitmap.height
      )
        return fail()
      if (data.page !== request.current) {
        bitmap.close()
        return
      }
      setImage(bitmap)
      clearTimeout(timer)
      setShown(data.page)
      setCount(total)
      onCount(total)
      host.scrollTo(0, 0)
    }
    host.appendChild(frame)
    return () => {
      disposed = true
      clearTimeout(timer)
      port.current = undefined
      port1.close()
      frame.remove()
    }
  }, [bytes, onCount, onError])

  function go(number: number) {
    const target = Number.isInteger(number) && number > 0 && number <= count ? number : page
    setEntry(String(target))
    if (target === page) return
    request.current = target
    setPage(target)
    port.current?.postMessage(target)
  }
  function adjust(direction: number) {
    setZoom((index) => (direction === 0 ? fit : Math.max(0, Math.min(steps.length - 1, index + direction))))
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing || event.altKey || event.defaultPrevented) return
      if (event.ctrlKey && ['-', '=', '+', '0'].includes(event.key)) {
        event.preventDefault()
        adjust(event.key === '-' ? -1 : event.key === '0' ? 0 : 1)
      } else if (
        !event.ctrlKey &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
      ) {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
          event.preventDefault()
          go(page + (event.key === 'PageUp' ? -1 : 1))
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const width = Math.max(1, Math.floor((Math.min(size.width, size.height * ratio) * steps[zoom]) / 100))
  // Resample the source once per zoom or size change, at the display pixel
  // density. Letting CSS downscale the full print bitmap blurs small type.
  useLayoutEffect(() => {
    if (!image) return
    const canvas = paper.current!
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return onError()
    const pixels = Math.min(image.width, Math.ceil(width * window.devicePixelRatio))
    canvas.width = pixels
    canvas.height = Math.max(1, Math.round(pixels / ratio))
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  }, [image, width, ratio, onError])
  useEffect(() => () => image?.close(), [image])
  return (
    <section
      className="print-preview"
      aria-label="PDF preview"
      data-zoom={steps[zoom]}
      data-page={shown || undefined}
      data-count={count || undefined}
    >
      <div className="pp-well" ref={box} tabIndex={0} aria-label="Page preview" aria-busy={shown !== page}>
        <canvas
          ref={paper}
          aria-label={shown ? 'Page ' + shown + ' of ' + count : 'Rendering preview'}
          style={{ width, visibility: ratio ? 'visible' : 'hidden' }}
        />
      </div>
      {!shown && (
        <div className="pp-wait">
          <LoaderCircle className="spin" />
          Rendering preview…
        </div>
      )}
      <div className="pp-tools">
        <IconButton title="Previous page" onClick={() => go(page - 1)} disabled={page <= 1}>
          <ChevronLeft />
        </IconButton>
        <input
          aria-label="Preview page"
          inputMode="numeric"
          value={entry}
          disabled={!count}
          maxLength={6}
          onFocus={(e) => e.target.select()}
          onChange={(event) => {
            if (/^\d*$/.test(event.target.value)) setEntry(event.target.value)
          }}
          onBlur={() => go(Number(entry))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              go(Number(entry))
              event.currentTarget.select()
            }
          }}
        />
        <span className="pp-count" aria-live="polite">
          of {count || '…'}
        </span>
        <IconButton title="Next page" onClick={() => go(page + 1)} disabled={page >= count}>
          <ChevronRight />
        </IconButton>
        <span className="pp-divider" />
        <IconButton title="Zoom out" disabled={!zoom} onClick={() => adjust(-1)}>
          <Minus />
        </IconButton>
        <span className="pp-zoom">{steps[zoom]}%</span>
        <IconButton title="Zoom in" disabled={zoom === steps.length - 1} onClick={() => adjust(1)}>
          <Plus />
        </IconButton>
        <IconButton title="Fit page" aria-pressed={zoom === fit} onClick={() => adjust(0)}>
          <Scan />
        </IconButton>
      </div>
    </section>
  )
}
