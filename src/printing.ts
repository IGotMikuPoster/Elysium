import { dialog, type BrowserWindow, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { open, rename, rm } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import {
  pdfOptions,
  printerOptions,
  printFilename,
  printSettings,
  type PrintSettings,
} from './print-model.ts'
import type { PrintRequest, PrintResult } from './shared.ts'

type Preview = { token: string; settings: PrintSettings; bytes: Buffer }
const expired = { error: 'The page changed. Open Print again.' }
const limit = 64 * 1024 * 1024

// The shell may request actions by ID. Document bytes, output paths and native options
// always come from Chromium, the Windows dialog and validated settings respectively.
export class PrintSession {
  readonly id = randomUUID()
  private generation = 0
  private active = true
  private preview?: Preview
  private output = false
  private rendering: Promise<void> = Promise.resolve()
  private wc: WebContents
  private win: BrowserWindow
  private title: string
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
    this.preview = undefined
    this.wc.off('did-start-navigation', this.invalidate)
  }

  private async render(settings: PrintSettings, generation: number): Promise<PrintResult> {
    const current = () => this.valid() && generation === this.generation
    if (!current()) return expired
    try {
      const bytes = await this.wc.printToPDF(pdfOptions(settings))
      if (!current()) return expired
      if (bytes.length > limit)
        return { error: 'PDF exceeds 64 MiB. Choose fewer pages or turn off background graphics.' }
      if (bytes.length < 5 || bytes.toString('ascii', 0, 5) !== '%PDF-')
        return { error: 'Could not create this PDF. Try refreshing the preview.' }
      const token = randomUUID()
      this.preview = { token, settings, bytes }
      return { token, bytes }
    } catch {
      return {
        error: settings.range
          ? 'Could not print that range. Check the page numbers or try all pages.'
          : 'Could not create a preview. Wait for the page to finish loading and try again.',
      }
    }
  }

  private async save(preview: Preview): Promise<PrintResult> {
    const choice = await dialog.showSaveDialog(this.win, {
      title: 'Save PDF',
      defaultPath: printFilename(this.title),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
      properties: ['showOverwriteConfirmation', 'dontAddToRecent'],
    })
    if (!this.valid()) return expired
    if (choice.canceled || !choice.filePath) return { cancelled: true }
    const path = choice.filePath
    if (extname(path).toLowerCase() !== '.pdf') return { error: 'Choose a filename ending in .pdf.' }
    // Avoid leaving a partial document or truncating an existing file on write failure.
    const temp = join(dirname(path), '.elysium-' + randomUUID() + '.tmp')
    const file = await open(temp, 'wx', 0o600)
    try {
      try {
        await file.writeFile(preview.bytes)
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

  private print(preview: Preview): Promise<PrintResult> {
    // Always use the interactive system dialog. The live document may have changed.
    return new Promise((resolve) => {
      this.wc.print(printerOptions(preview.settings), (success, reason) => {
        if (success) resolve({ printed: true })
        else if (/cancel/i.test(reason)) resolve({ cancelled: true })
        else resolve({ error: 'Windows could not print this page. Check the printer or save a PDF.' })
      })
    })
  }

  async handle(request: PrintRequest): Promise<PrintResult> {
    if (!request || !this.valid()) return expired
    if (this.output) return { error: 'Finish the current print or save dialog first.' }
    if (request.type === 'preview') {
      const generation = ++this.generation
      this.preview = undefined
      const settings = printSettings(request.settings)
      if (!settings) return { error: 'Check the paper, scale and page range.' }
      // Chromium can run one PDF job per view. Skip queued jobs superseded by later edits.
      const result = this.rendering.then(() => this.render(settings, generation))
      this.rendering = result.then(
        () => {},
        () => {},
      )
      return result
    }
    const preview = this.preview
    if (!preview || request.token !== preview.token || (request.type !== 'save' && request.type !== 'print'))
      return { error: 'Refresh the preview before printing.' }
    if (!this.win.isFocused()) return { error: 'Return to Elysium and try again.' }
    this.output = true
    try {
      return request.type === 'save' ? await this.save(preview) : await this.print(preview)
    } catch {
      return {
        error:
          request.type === 'save'
            ? 'Could not save this PDF. Choose another filename or location.'
            : 'Could not open the system print dialog.',
      }
    } finally {
      this.output = false
    }
  }
}
