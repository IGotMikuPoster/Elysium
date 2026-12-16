import { clipboard, ClipboardItem, nativeImage, screen } from 'electron'
import { randomUUID } from 'node:crypto'
import { PageSession } from './page-session.ts'
import {
  captureSize,
  renderBitmap,
  validEdits,
  type CaptureRequest,
  type CaptureResult,
  type CaptureMode,
} from './capture-model.ts'

type Stage = () => undefined | (() => void)
type Preview = { token: string; bytes: Buffer; width: number; height: number }
const expired = { error: 'The page changed. Open Page capture again.' }
const large = {
  error:
    'This image is too large. Try Visible area or zoom out. The limit is 16 megapixels and 16,384 pixels per side.',
}
const failure = { error: 'Could not capture this page. Wait for it to finish loading and try again.' }
const maxBytes = 70 * 1024 * 1024

// Capture only the active web contents. The interface never supplies pixels,
// a filesystem path, a target view, or a Chromium command.
export class CaptureSession extends PageSession {
  private preview?: Preview
  private generation = 0
  private queue: Promise<void> = Promise.resolve()
  private exporting = false
  private detach?: () => void
  private rendering = false

  override dispose() {
    this.generation++
    this.preview = undefined
    // Invalidate output immediately. Detaching mid-capture can strand the
    // renderer at full-document size. Release the surface in render's finally.
    super.dispose()
  }

  private async screenshot(mode: CaptureMode, current: () => boolean): Promise<Buffer | { error: string }> {
    if (mode === 'visible') {
      const image = await this.wc.capturePage()
      if (!current()) return expired
      if (image.isEmpty()) return failure
      const { width, height } = image.getSize()
      if (!captureSize(width, height)) return large
      return image.toPNG()
    }

    // Only attach for the two fixed Page calls. Don't interfere with an existing
    // session. Chromium renders beyond the viewport without scrolling the page.
    const protocol = this.wc.debugger
    if (protocol.isAttached()) return { error: 'Full page is busy. Try Visible area or try again later.' }
    protocol.attach('1.3')
    let owned = true
    const release = () => {
      owned = false
    }
    protocol.once('detach', release)
    this.detach = () => {
      this.detach = undefined
      protocol.off('detach', release)
      if (owned && !this.wc.isDestroyed() && protocol.isAttached()) protocol.detach()
    }
    const metrics = await protocol.sendCommand('Page.getLayoutMetrics')
    if (!current() || !owned) return expired
    // The device-pixel dimensions include both page zoom and display scale.
    // The clip expects device-independent pixels, so retain the page zoom.
    const { width, height } = metrics.contentSize
    if (!captureSize(Math.ceil(width), Math.ceil(height))) return large
    const scale = screen.getDisplayMatching(this.win.getBounds()).scaleFactor
    if (!Number.isFinite(scale) || scale <= 0) return failure
    const result = await protocol.sendCommand('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: width / scale, height: height / scale, scale: 1 },
    })
    if (!current() || !owned) return expired
    if (typeof result?.data !== 'string') return failure
    if (result.data.length > Math.ceil(maxBytes / 3) * 4) return large
    return Buffer.from(result.data, 'base64')
  }

  private async render(mode: CaptureMode, generation: number, stage: Stage): Promise<CaptureResult> {
    const current = () => this.valid() && generation === this.generation && this.rendering
    if (!this.valid() || generation !== this.generation) return expired
    const release = stage()
    if (!release) return { error: 'A previous capture is finishing. Try again in a moment.' }
    this.rendering = true
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const bytes = await Promise.race([
        this.screenshot(mode, current),
        new Promise<{ error: string }>((resolve) => {
          timeout = setTimeout(
            () => resolve({ error: 'Capture timed out. Try Visible area or refresh the preview.' }),
            12000,
          )
        }),
      ])
      if (!current()) return expired
      if (!Buffer.isBuffer(bytes)) return bytes
      if (
        bytes.length < 33 ||
        bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
        bytes.toString('ascii', 12, 16) !== 'IHDR'
      )
        return failure
      const width = bytes.readUInt32BE(16),
        height = bytes.readUInt32BE(20)
      if (bytes.length > maxBytes || !captureSize(width, height)) return large
      const token = randomUUID()
      this.preview = { token, bytes, width, height }
      return this.preview
    } catch {
      return mode === 'full' ? { error: 'Could not capture the full page. Try Visible area.' } : failure
    } finally {
      clearTimeout(timeout)
      this.rendering = false
      try {
        this.detach?.()
      } finally {
        release()
      }
    }
  }

  async handle(request: CaptureRequest, stage: Stage): Promise<CaptureResult> {
    if (!this.valid() || !request || typeof request !== 'object') return expired
    if (this.exporting) return { error: 'Finish saving the image first.' }
    if (request.type === 'preview') {
      if (request.mode !== 'full' && request.mode !== 'visible') return failure
      const generation = ++this.generation
      this.preview = undefined
      const result = this.queue.then(() => this.render(request.mode, generation, stage))
      this.queue = result.then(
        () => {},
        () => {},
      )
      return result
    }
    const preview = this.preview
    if ((request.type !== 'save' && request.type !== 'copy') || !preview || preview.token !== request.token)
      return { error: 'Refresh the preview before exporting.' }
    if (!this.win.isFocused()) return { error: 'Return to Elysium and try again.' }
    const { bytes, width, height } = preview
    if (!validEdits(request.edits, width, height)) return { error: 'Check the cropped area and redactions.' }
    this.exporting = true
    try {
      // Flatten edits into a new bitmap. Neither the original metadata nor any
      // covered or discarded pixel is included in the exported image.
      const source = nativeImage.createFromBuffer(bytes)
      if (source.isEmpty() || source.getSize().width !== width || source.getSize().height !== height)
        return failure
      const result = renderBitmap(source.toBitmap(), width, height, request.edits)
      if (!result) return failure
      const image = nativeImage.createFromBitmap(result.bitmap, {
        width: result.width,
        height: result.height,
      })
      if (image.isEmpty()) return failure
      if (request.type === 'copy') {
        const png = new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' })
        await clipboard.write([new ClipboardItem({ 'image/png': png })])
        return { copied: true }
      }
      return await this.saveFile(image.toPNG(), 'png')
    } catch {
      return {
        error:
          request.type === 'copy'
            ? 'Could not copy the image. Try saving a PNG.'
            : 'Could not save this image. Choose a different location.',
      }
    } finally {
      this.exporting = false
    }
  }
}
