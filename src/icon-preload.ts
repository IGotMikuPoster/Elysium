import { ipcRenderer } from 'electron'
import { iconSources, readIcon } from './icon-source.ts'

// Decode in the sandbox as an image, never as a document. Keep the image and
// canvas detached from the site and pass only one fixed-size RGBA frame to IPC.
async function rasterize(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const image = new Image()
  const url = URL.createObjectURL(blob)
  const ready = Promise.withResolvers<void>()
  const abort = () => ready.reject(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  try {
    image.onload = () => ready.resolve()
    image.onerror = () => ready.reject(new Error('Invalid icon'))
    image.src = url
    await ready.promise
    signal.throwIfAborted()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height || width > 1024 || height > 1024) return
    const ctx = new OffscreenCanvas(32, 32).getContext('2d')
    if (!ctx) return
    const scale = 32 / Math.max(width, height)
    const w = width * scale
    const h = height * scale
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, (32 - w) / 2, (32 - h) / 2, w, h)
    const bytes = ctx.getImageData(0, 0, 32, 32).data
    for (let i = 3; i < bytes.length; i += 4) {
      if (bytes[i]) return new Uint8Array(bytes.buffer)
    }
  } finally {
    signal.removeEventListener('abort', abort)
    image.onload = image.onerror = null
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

// The budget is per document, including stops and restarts. A page that
// animates its favicon cannot keep making fetches or driving shell updates.
let remaining = 12

function watch(token: string) {
  let timer: number | undefined
  let lastSent = -Infinity
  let pending: AbortController | undefined
  let previous: string[] | undefined
  const scheme = matchMedia('(prefers-color-scheme: dark)')

  function publish(pixels: Uint8Array | null) {
    lastSent = performance.now()
    ipcRenderer.send('site-icon-pixels', token, pixels)
  }

  async function load(urls: string[], controller: AbortController) {
    for (const url of urls) {
      if (controller.signal.aborted || !remaining) break
      if (--remaining === 0) stopWatching()
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4000)])
      try {
        const image = await readIcon(url, signal)
        const pixels = image && (await rasterize(image, signal))
        if (pixels && !signal.aborted) {
          publish(pixels)
          return
        }
      } catch {
        // A missing icon, blocked request, corrupt file or expired document
        // should leave the tab usable with its local fallback.
      }
    }
    if (!controller.signal.aborted) publish(null)
  }

  function scan() {
    timer = undefined
    // The previous fetch may have finished while an update was waiting.
    const wait = lastSent + 1000 - performance.now()
    if (wait > 0) {
      timer = window.setTimeout(scan, Math.ceil(wait))
      return
    }
    const links = head?.querySelectorAll<HTMLLinkElement>('link[rel~="icon" i][href]') ?? []
    const urls = iconSources(links, location.href, (query) => matchMedia(query).matches)
    if (previous?.length === urls.length && previous.every((url, i) => urls[i] === url)) return
    previous = urls
    pending?.abort()
    pending = new AbortController()
    void load(urls, pending)
  }

  function schedule() {
    if (timer === undefined) timer = window.setTimeout(scan, 1000)
  }

  function stopWatching() {
    observer.disconnect()
    scheme.removeEventListener('change', schedule)
    window.clearTimeout(timer)
  }
  const relevant = (node: Node) => node instanceof HTMLLinkElement || node instanceof HTMLBaseElement
  const changedLinks = (nodes: NodeList) => Array.prototype.some.call(nodes, relevant)
  const observer = new MutationObserver((records) => {
    if (head !== document.head) {
      observeHead()
      schedule()
      return
    }
    for (const record of records) {
      if (relevant(record.target) || changedLinks(record.addedNodes) || changedLinks(record.removedNodes)) {
        schedule()
        return
      }
    }
  })
  let head: HTMLHeadElement | null
  function observeHead() {
    observer.disconnect()
    head = document.head instanceof HTMLHeadElement ? document.head : null
    // Detect a replaced head without observing the entire body of the page.
    if (document.documentElement) observer.observe(document.documentElement, { childList: true })
    if (head)
      observer.observe(head, {
        subtree: true,
        childList: true,
        attributeFilter: ['href', 'rel', 'media', 'type', 'sizes'],
      })
  }
  observeHead()
  scheme.addEventListener('change', schedule)
  scan()
  return () => {
    stopWatching()
    pending?.abort()
  }
}

if (process.isMainFrame) {
  let stop: (() => void) | undefined
  ipcRenderer.on('site-icon', (_event, token: string | null) => {
    stop?.()
    stop = undefined
    if (token && remaining && window === window.top && /^https?:$/.test(location.protocol))
      stop = watch(token)
  })
  window.addEventListener('pagehide', (event) => {
    if (event.isTrusted) {
      stop?.()
      stop = undefined
    }
  })
}
