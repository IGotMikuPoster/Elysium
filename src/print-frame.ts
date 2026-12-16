// The PDF renderer lives in a sandboxed, opaque-origin frame. It has no shell
// bridge, network access, links, forms or script execution from the document.
import 'pdfjs-dist/build/pdf.worker.mjs'
import { getDocument, type RenderTask } from 'pdfjs-dist'

window.addEventListener('message', async function start(event) {
  if (event.source !== parent || !(event.data instanceof Uint8Array) || event.ports.length !== 1) return
  window.removeEventListener('message', start)
  const port = event.ports[0]
  const failed = () => port.postMessage({ error: true })
  try {
    const pdf = await getDocument({
      data: event.data,
      useWorkerFetch: false,
      useWasm: false,
      enableXfa: false,
      canvasMaxAreaInBytes: 32 * 1024 * 1024,
      verbosity: 0,
    }).promise
    let serial = 0
    let task: RenderTask | undefined
    port.onmessage = async ({ data: pageNumber }) => {
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) return
      const id = ++serial
      task?.cancel()
      try {
        const page = await pdf.getPage(pageNumber)
        if (id !== serial) return
        const base = page.getViewport({ scale: 1 })
        const scale = Math.min(3, 2400 / Math.max(base.width, base.height))
        const viewport = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        task = page.render({ canvas, viewport, intent: 'print' })
        await task.promise
        const bitmap = await createImageBitmap(canvas)
        page.cleanup()
        if (id === serial) port.postMessage({ page: pageNumber, bitmap }, [bitmap])
        else bitmap.close()
      } catch {
        if (id === serial) failed()
      }
    }
    port.postMessage({ count: pdf.numPages })
  } catch {
    failed()
  }
})
