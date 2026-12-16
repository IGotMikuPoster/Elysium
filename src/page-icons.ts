import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { webURL } from './shared.ts'

const side = 32
function chunk(name: string, data = Buffer.alloc(0)) {
  const part = Buffer.alloc(data.length + 12)
  part.writeUInt32BE(data.length)
  part.write(name, 4)
  part.set(data, 8)
  part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4)
  return part
}

// Accept only fixed-size raw pixels from the sandbox. Never give the browser
// shell an arbitrary image file, URL, animation or embedded SVG document.
export function iconPNG(pixels: unknown) {
  const stride = side * 4
  if (!(pixels instanceof Uint8Array) || pixels.length !== stride * side) return
  const rows = Buffer.alloc((stride + 1) * side)
  for (let y = 0; y < side; y++) rows.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(side)
  header.writeUInt32BE(side, 4)
  header.set([8, 6], 8)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 1 })),
    chunk('IEND'),
  ])
}

type DocumentIcon = {
  origin?: string
  token?: string
  key?: string
  enabled: boolean
  changes: number
}

// Each browsing partition has a separate registry. A key lives only as
// long as its document and is unrelated to the URL chosen by the site.
export class PageIcons {
  private entries = new Map<WebContents, DocumentIcon>()
  private images = new Map<string, Buffer>()
  private allowed: (host: string) => boolean

  constructor(allowed: (host: string) => boolean) {
    this.allowed = allowed
  }

  private clear(entry: DocumentIcon) {
    if (entry.key) this.images.delete(entry.key)
    entry.key = undefined
  }

  private sync(wc: WebContents, entry: DocumentIcon) {
    if (wc.isDestroyed() || !entry.origin) return
    const enabled = entry.enabled && this.allowed(new URL(entry.origin).hostname)
    if (enabled === !!entry.token) return
    this.clear(entry)
    entry.token = enabled ? randomUUID() : undefined
    entry.changes = 0
    wc.send('site-icon', entry.token ?? null)
  }

  refresh() {
    for (const [wc, entry] of this.entries) this.sync(wc, entry)
  }

  keep(wc: WebContents) {
    const entry = this.entries.get(wc)
    if (!entry || entry.enabled) return
    entry.enabled = true
    this.sync(wc, entry)
  }

  attach(wc: WebContents, enabled: boolean, changed: () => void) {
    const entry: DocumentIcon = { enabled, changes: 0 }
    this.entries.set(wc, entry)
    const reset = () => {
      this.clear(entry)
      entry.token = entry.origin = undefined
    }
    wc.once('destroyed', () => {
      reset()
      this.entries.delete(wc)
    })
    wc.on('render-process-gone', reset)
    wc.on('did-navigate', reset)
    wc.on('did-fail-load', (_event, code, _error, _url, main) => {
      if (main && code !== -3) reset()
    })
    wc.on('dom-ready', () => {
      entry.origin = webURL(wc.getURL())?.origin
      this.sync(wc, entry)
    })
    wc.ipc.on('site-icon-pixels', (event, token: unknown, pixels: unknown) => {
      if (
        !entry.token ||
        token !== entry.token ||
        wc.isDestroyed() ||
        event.senderFrame !== wc.mainFrame ||
        webURL(wc.getURL())?.origin !== entry.origin ||
        entry.changes >= 24
      )
        return
      if (pixels === null) {
        if (!entry.key) return
        this.clear(entry)
      } else {
        const png = iconPNG(pixels)
        if (!png || (entry.key && this.images.get(entry.key)?.equals(png))) return
        this.clear(entry)
        entry.key = randomUUID()
        this.images.set(entry.key, png)
      }
      entry.changes++
      changed()
    })
  }

  key(wc: WebContents, url: string) {
    const entry = this.entries.get(wc)
    if (entry?.key && entry.origin === webURL(url)?.origin) return entry.key
  }

  bytes(key: string) {
    return this.images.get(key)
  }
}
