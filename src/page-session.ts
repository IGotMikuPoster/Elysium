import { dialog, type BrowserWindow, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { open, rename, rm } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { printFilename } from './print-model.ts'
import { captureFilename } from './capture-model.ts'

// Bind the preview and all output to the original page. A same-address reload
// also ends the session even if the native tab and URL have not changed.
export class PageSession {
  readonly id = randomUUID()
  private active = true
  protected wc: WebContents
  protected win: BrowserWindow
  protected title: string
  private current: () => boolean
  private invalidate: (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => void

  constructor(
    win: BrowserWindow,
    wc: WebContents,
    title: string,
    current: () => boolean,
    dismiss: () => void,
  ) {
    this.wc = wc
    this.win = win
    this.title = title
    this.current = current
    this.invalidate = (event) => {
      if (event.isMainFrame && this.active) dismiss()
    }
    wc.on('did-start-navigation', this.invalidate)
  }

  valid() {
    return this.active && !this.wc.isDestroyed() && !this.win.isDestroyed() && this.current()
  }

  dispose() {
    this.active = false
    this.wc.off('did-start-navigation', this.invalidate)
  }

  protected async saveFile(bytes: Buffer, extension: 'pdf' | 'png') {
    const expired = { error: 'The page changed. Open the preview again.' }
    const pdf = extension === 'pdf'
    const choice = await dialog.showSaveDialog(this.win, {
      title: pdf ? 'Save PDF' : 'Save PNG',
      defaultPath: pdf ? printFilename(this.title) : captureFilename(),
      filters: [{ name: pdf ? 'PDF document' : 'PNG image', extensions: [extension] }],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    })
    if (!this.valid()) return expired
    if (choice.canceled || !choice.filePath) return { cancelled: true }
    const path = choice.filePath
    if (extname(path).toLowerCase() !== '.' + extension)
      return { error: 'Choose a filename ending in .' + extension + '.' }
    // Avoid leaving a partial document or truncating an existing file on write failure.
    const temp = join(dirname(path), '.elysium-' + randomUUID() + '.tmp')
    const file = await open(temp, 'wx', 0o600)
    try {
      try {
        await file.writeFile(bytes)
        await file.sync()
      } finally {
        await file.close()
      }
      if (!this.valid()) return expired
      await rename(temp, path)
      return { saved: true }
    } finally {
      await rm(temp, { force: true }).catch(() => {})
    }
  }
}
