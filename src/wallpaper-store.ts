import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, unlinkSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { writeAtomic } from './store.ts'
import type { Protector } from './vault.ts'
import {
  defaultWallpaperSettings,
  type Palette,
  type Wallpaper,
  type WallpaperSettings,
  type WallpaperResult,
  type WallpaperRequest,
} from './shared.ts'
import {
  inspectWallpaper,
  isPreparedWallpaper,
  MAX_PREPARED_BYTES,
  MAX_WALLPAPER_BYTES,
} from './wallpaper-image.ts'

type Picture = { image: Wallpaper; bytes: Buffer }
type Editor = { id: string; busy: boolean; ticket?: string; draft?: Picture }
export type WallpaperAction =
  WallpaperRequest | { type: 'stage'; ticket: string; bytes: Uint8Array; palette: Palette }
type Result = WallpaperResult & { ticket?: string; bytes?: Buffer }
const expired = { error: 'This background editor is no longer active.' }
const maxRecord = 9 * 1024 * 1024

function settingsFor(value: WallpaperSettings) {
  if (!value) return
  const { x, y, zoom, tint, blur, align, fit } = value
  const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
  if (
    !within(x, 0, 100) ||
    !within(y, 0, 100) ||
    !within(zoom, 100, 200) ||
    !within(tint, 0, 90) ||
    !within(blur, 0, 24) ||
    !['left', 'right', 'center'].includes(align) ||
    !['cover', 'contain'].includes(fit)
  )
    return
  return { x, y, zoom, tint, blur, align, fit }
}

function picture(bytes: Uint8Array, colors: Palette, raw: WallpaperSettings): Picture | undefined {
  const settings = settingsFor(raw)
  if (!settings || !colors || !isPreparedWallpaper(bytes)) return
  const { base, accent, glow } = colors
  if (![base, accent, glow].every((value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)))
    return
  const { width, height } = inspectWallpaper(bytes)!
  return {
    bytes: Buffer.from(bytes),
    image: { token: randomUUID(), width, height, settings, palette: { base, accent, glow } },
  }
}

// Bound the read itself even if a selected file grows while it is being opened.
async function readBounded(path: string, limit: number) {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) return
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, null)
      if (!bytesRead) return
      offset += bytesRead
    }
    return bytes
  } finally {
    await file.close()
  }
}

export class WallpaperStore {
  private folder: string
  private protector: Protector | null
  private revision = 0
  private current?: Picture
  private editor?: Editor
  space = ''
  loading = false
  unavailable = false

  constructor(dir: string, protector: Protector | null) {
    this.folder = join(dir, 'wallpapers')
    this.protector = protector
  }

  private path(space: string, create = false) {
    if (!/^[a-z0-9-]{1,64}$/.test(space) || /^(private|con|prn|aux|nul|com\d|lpt\d)$/.test(space))
      throw new Error('Invalid Space')
    const dir = lstatSync(this.folder, { throwIfNoEntry: false })
    if (dir && !dir.isDirectory()) throw new Error('Invalid wallpaper directory')
    if (!dir && create) mkdirSync(this.folder, { mode: 0o700 })
    const path = join(this.folder, space + '.bin')
    const file = lstatSync(path, { throwIfNoEntry: false })
    if (file && !file.isFile()) throw new Error('Invalid background file')
    return file || create ? path : undefined
  }

  async select(space: string) {
    const revision = ++this.revision
    this.dismiss()
    this.space = space
    this.current = undefined
    this.unavailable = false
    this.loading = false
    if (space === 'private') return
    try {
      const file = this.path(space)
      if (!file) return
      this.loading = true
      const bytes = await readBounded(file, maxRecord)
      if (!bytes || !this.protector) throw new Error()
      const data = JSON.parse(await this.protector.unprotect(bytes))
      if (revision !== this.revision) return
      if (
        data?.version !== 1 ||
        data.space !== space ||
        typeof data.bytes !== 'string' ||
        data.bytes.length > (MAX_PREPARED_BYTES * 4) / 3
      )
        throw new Error()
      const decoded = Buffer.from(data.bytes, 'base64')
      if (decoded.toString('base64') !== data.bytes) throw new Error()
      this.current = picture(decoded, data.palette, data.settings)
      this.unavailable = !this.current
    } catch {
      if (revision === this.revision) this.unavailable = true
    } finally {
      if (revision === this.revision) this.loading = false
    }
  }

  snapshot(space: string) {
    if (space !== this.space || space === 'private') return {}
    return {
      wallpaper: this.current?.image,
      wallpaperId: this.editor?.id,
      wallpaperUnavailable: this.unavailable,
      wallpaperLoading: this.loading,
    }
  }

  bytes(space: string, token: string) {
    if (space !== this.space || space === 'private' || !token) return
    if (this.current?.image.token === token) return this.current.bytes
    if (this.editor?.draft?.image.token === token) return this.editor.draft.bytes
  }

  begin() {
    if (!this.space || this.space === 'private') return
    this.editor = { id: randomUUID(), busy: false }
    return this.editor.id
  }

  dismiss() {
    this.editor = undefined
  }

  drop(space: string) {
    try {
      const path = this.path(space)
      if (path) unlinkSync(path)
      if (space === this.space) {
        this.revision++
        this.loading = false
        this.current = undefined
        this.unavailable = false
        this.dismiss()
      }
      return true
    } catch {
      return false
    }
  }

  async run(id: string, request: WallpaperAction, pick: () => Promise<string | undefined>): Promise<Result> {
    const editor = this.editor
    const space = this.space
    if (!editor || editor.id !== id || space === 'private') return expired
    if (editor.busy || this.loading) return { error: 'Wait for the picture to finish loading.' }
    editor.busy = true
    try {
      if (request?.type === 'remove') {
        return this.drop(space) ? { saved: true } : { error: 'Could not remove the saved background.' }
      }
      if (!this.protector) return { error: 'Windows protection is unavailable.' }
      if (request?.type === 'choose') {
        editor.ticket = undefined
        const path = await pick()
        if (editor !== this.editor) return expired
        if (!path) return { cancelled: true }
        if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || !lstatSync(path).isFile())
          return { error: 'Choose a picture on this device.' }
        const bytes = await readBounded(path, MAX_WALLPAPER_BYTES)
        if (editor !== this.editor) return expired
        if (!bytes || !inspectWallpaper(bytes))
          return {
            error: 'Choose a still PNG, JPEG or WebP up to 16 MB, 24 megapixels and 8192 pixels per side.',
          }
        editor.ticket = randomUUID()
        return { ticket: editor.ticket, bytes }
      }
      if (request?.type === 'stage') {
        if (!editor.ticket || request.ticket !== editor.ticket) return expired
        editor.ticket = undefined
        const draft = picture(request.bytes, request.palette, defaultWallpaperSettings)
        if (!draft) return { error: 'This picture could not be prepared.' }
        editor.draft = draft
        return { image: draft.image }
      }
      if (request?.type !== 'save') return expired
      const source = [editor.draft, this.current].find((item) => item && item.image.token === request.token)
      const settings = settingsFor(request.settings)
      if (!source || !settings) return { error: 'Choose a valid picture and layout.' }
      const { palette } = source.image
      const record = JSON.stringify({
        version: 1,
        space,
        settings,
        palette,
        bytes: source.bytes.toString('base64'),
      })
      const protectedData = await this.protector.protect(record)
      if (this.editor !== editor) return expired
      if (!protectedData.length || protectedData.length > maxRecord) throw new Error()
      writeAtomic(this.path(space, true)!, protectedData)
      this.current = { bytes: source.bytes, image: { ...source.image, settings } }
      this.unavailable = false
      this.dismiss()
      return { saved: true }
    } catch {
      return {
        error:
          request?.type === 'choose'
            ? 'Could not read the selected picture.'
            : 'Could not save your background. The previous picture was kept.',
      }
    } finally {
      editor.busy = false
    }
  }
}
