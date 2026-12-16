import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import type { DownloadItem } from 'electron'
import { webURL, type Download, type DownloadAction } from './shared.ts'
import { progressPercent } from './download-model.ts'

type Options = {
  changed: () => void
  message: (text: string) => void
  reveal: (path: string) => void
  now?: () => number
}

const bytes = (value: number) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)

// Show the chosen filename, stripping directional controls that can disguise an extension.
function displayName(file: string) {
  return (
    basename(file).replace(/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '') || 'Download'
  )
}

// One manager per site partition. The renderer only receives the display records.
// Both native download handles and user-selected filesystem paths stay here.
export class DownloadManager {
  readonly items: Download[] = []
  private pending = new Map<string, DownloadItem>()
  private finished = new Map<string, string | undefined>()
  private stopped = false
  private options: Options
  private now: () => number

  constructor(options: Options) {
    this.options = options
    this.now = options.now ?? Date.now
  }

  get activeCount() {
    return this.pending.size
  }

  start(item: DownloadItem) {
    if (this.stopped) {
      item.cancel()
      return
    }
    const id = randomUUID()
    const record: Download = {
      id,
      file: displayName(item.getFilename()),
      host: webURL(item.getURL())?.host ?? '',
      state: 'progressing',
      received: 0,
      total: 0,
      speed: 0,
      progress: 0,
      started: this.now(),
      resumable: false,
    }
    this.items.unshift(record)
    this.pending.set(id, item)
    const update = (_event?: unknown, state?: string) => {
      if (!this.pending.has(id)) return
      record.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      record.resumable = record.state === 'paused' || (record.state === 'interrupted' && item.canResume())
      this.measure(item, record)
      this.options.changed()
    }
    item.on('updated', update)
    item.once('done', (_event, status) => {
      item.removeListener('updated', update)
      if (!this.pending.delete(id)) return
      record.state = status === 'interrupted' ? 'failed' : status
      record.resumable = false
      record.finished = this.now()
      const path = this.measure(item, record)
      this.finished.set(id, status === 'completed' && isAbsolute(path) ? path : undefined)
      // Evict by completion order so a long-running transfer stays visible when it finishes.
      if (this.finished.size > 200) {
        const oldest = this.finished.keys().next().value
        this.remove(this.items.find((entry) => entry.id === oldest)!)
      }
      this.options.changed()
    })
    update()
  }

  private measure(item: DownloadItem, record: Download) {
    record.received = bytes(item.getReceivedBytes())
    record.total = bytes(item.getTotalBytes())
    record.progress = record.state === 'completed' ? 100 : progressPercent(record.received, record.total)
    record.speed = record.state === 'progressing' ? bytes(item.getCurrentBytesPerSecond()) : 0
    const path = item.getSavePath()
    if (path) record.file = displayName(path)
    return path
  }

  private remove(record: Download) {
    this.finished.delete(record.id)
    this.items.splice(this.items.indexOf(record), 1)
  }

  async action(action: DownloadAction, id?: string) {
    if (this.stopped) return
    if (action === 'clear') {
      for (const record of [...this.items]) if (!this.pending.has(record.id)) this.remove(record)
      this.options.changed()
      return
    }
    if (action === 'pauseAll' || action === 'resumeAll') {
      for (const key of [...this.pending.keys()])
        void this.action(action === 'pauseAll' ? 'pause' : 'resume', key)
      return
    }
    const record = this.items.find((entry) => entry.id === id)
    if (!record) return
    const item = this.pending.get(record.id)
    if (item) {
      try {
        if (action === 'cancel') item.cancel()
        else if (action === 'pause' && record.state === 'progressing') item.pause()
        else if (action === 'resume' && record.resumable) item.resume()
      } catch {
        this.options.message('Could not update this download.')
      }
      return
    }
    if (action === 'remove') {
      this.remove(record)
      this.options.changed()
      return
    }
    if (action !== 'show' || record.state !== 'completed') return
    const path = this.finished.get(record.id)
    const exists =
      path &&
      (await lstat(path).then(
        (info) => info.isFile(),
        () => false,
      ))
    // The user may have discarded the list or ended Private during the disk check.
    if (this.stopped || !this.items.includes(record)) return
    record.missing = !exists
    this.options.changed()
    if (!exists) return this.options.message('File unavailable. It may have been moved or deleted.')
    try {
      this.options.reveal(path)
    } catch {
      this.options.message('Could not show the file in its folder.')
    }
  }

  dispose() {
    this.stopped = true
    const pending = [...this.pending.values()]
    this.pending.clear()
    this.finished.clear()
    this.items.length = 0
    for (const item of pending) {
      try {
        item.cancel()
      } catch {
        // A native handle can be destroyed while the session is closing.
      }
    }
  }
}
