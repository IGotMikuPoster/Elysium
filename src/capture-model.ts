export type CaptureMode = 'visible' | 'full'
export type Rect = { x: number; y: number; width: number; height: number }
export type CaptureEdits = { crop?: Rect; redactions: Rect[] }
export type CaptureRequest =
  { type: 'preview'; mode: CaptureMode } | { type: 'save' | 'copy'; token: string; edits: CaptureEdits }
export type CaptureResult = {
  error?: string
  token?: string
  bytes?: Uint8Array
  width?: number
  height?: number
  saved?: boolean
  copied?: boolean
  cancelled?: boolean
}

// A document title could disclose the very details a user just covered.
export function captureFilename(now = new Date()): string {
  const part = (n: number) => String(n).padStart(2, '0')
  const date = [now.getFullYear(), part(now.getMonth() + 1), part(now.getDate())].join('-')
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(part).join('-')
  return 'Elysium ' + date + ' ' + time + '.png'
}

function dimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 16384
}

export function captureSize(width: unknown, height: unknown): boolean {
  return dimension(width) && dimension(height) && width * height <= 16 * 1024 * 1024
}

type Point = { x: number; y: number }

// Drag coordinates are in original image pixels, independent of preview zoom.
// Round outwards so every pixel touched by a redaction is covered.
export function dragRect(start: Point, end: Point, width: number, height: number): Rect | undefined {
  if (!captureSize(width, height) || ![start?.x, start?.y, end?.x, end?.y].every(Number.isFinite)) return
  const left = Math.max(0, Math.min(start.x, end.x))
  const top = Math.max(0, Math.min(start.y, end.y))
  const right = Math.min(width, Math.max(start.x, end.x))
  const bottom = Math.min(height, Math.max(start.y, end.y))
  if (left >= right || top >= bottom) return
  const x = Math.floor(left)
  const y = Math.floor(top)
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y }
}

function record(input: unknown): input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const prototype = Object.getPrototypeOf(input)
  return prototype === null || prototype === Object.prototype
}

function validRect(input: unknown, width: number, height: number): input is Rect {
  if (!record(input) || Reflect.ownKeys(input).length !== 4) return false
  const { x, y, width: w, height: h } = input
  return (
    typeof x === 'number' &&
    Number.isInteger(x) &&
    x >= 0 &&
    typeof y === 'number' &&
    Number.isInteger(y) &&
    y >= 0 &&
    dimension(w) &&
    dimension(h) &&
    x + w <= width &&
    y + h <= height
  )
}

// Validate the complete edit set before exporting. Skipping an invalid rectangle
// could reveal pixels the user thought they had covered.
export function validEdits(input: unknown, width: number, height: number): input is CaptureEdits {
  if (!captureSize(width, height) || !record(input) || !Object.hasOwn(input, 'redactions')) return false
  if (Reflect.ownKeys(input).some((key) => key !== 'crop' && key !== 'redactions')) return false
  const { crop, redactions } = input
  if (crop !== undefined && !validRect(crop, width, height)) return false
  if (!Array.isArray(redactions) || redactions.length > 50) return false
  if (Reflect.ownKeys(redactions).length !== redactions.length + 1) return false
  for (let i = 0; i < redactions.length; i++) {
    if (!Object.hasOwn(redactions, i) || !validRect(redactions[i], width, height)) return false
  }
  return true
}

// Only the main process calls this with the native Windows BGRA bitmap. Both
// crop and redaction coordinates stay relative to the original snapshot.
export function renderBitmap(
  source: Buffer,
  width: number,
  height: number,
  edits: CaptureEdits,
): { bitmap: Buffer; width: number; height: number } | undefined {
  if (!validEdits(edits, width, height) || !Buffer.isBuffer(source) || source.length !== width * height * 4)
    return
  const crop = edits.crop ?? { x: 0, y: 0, width, height }
  const stride = crop.width * 4
  const bitmap = Buffer.alloc(stride * crop.height)
  const black = Buffer.from([0, 0, 0, 255])
  const right = crop.x + crop.width
  // Process overlapping masks from left to right, writing each covered pixel once.
  const masks = edits.redactions.toSorted((a, b) => a.x - b.x)
  for (let row = 0; row < crop.height; row++) {
    const y = crop.y + row
    const offset = (y * width + crop.x) * 4
    const out = row * stride
    source.copy(bitmap, out, offset, offset + stride)
    let cursor = crop.x
    for (const mask of masks) {
      if (mask.x >= right || cursor === right) break
      if (y < mask.y || y >= mask.y + mask.height) continue
      const start = Math.max(cursor, mask.x)
      const end = Math.min(right, mask.x + mask.width)
      if (start >= end) continue
      bitmap.fill(black, out + (start - crop.x) * 4, out + (end - crop.x) * 4)
      cursor = end
    }
  }
  return { bitmap, width: crop.width, height: crop.height }
}
