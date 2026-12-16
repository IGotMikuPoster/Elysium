export const MAX_WALLPAPER_BYTES = 16 * 1024 * 1024
export const MAX_PREPARED_BYTES = 6 * 1024 * 1024
export const MAX_PREPARED_SIDE = 3840

type Size = { width: number; height: number }
type Wallpaper = Size & { type: 'image/png' | 'image/jpeg' | 'image/webp' }
const webpFlags: Record<string, number> = { ICCP: 0x20, ALPH: 0x10, EXIF: 0x08, 'XMP ': 0x04 }

function tag(view: DataView, offset: number) {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  )
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

// Each PNG chunk ends with the CRC-32 of its four-byte name and payload.
function validChecksum(view: DataView, start: number, end: number) {
  let crc = 0xffffffff
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ view.getUint8(i)) & 255]
  return ~crc >>> 0 === view.getUint32(end)
}

function png(view: DataView): Size | undefined {
  if (
    view.byteLength < 33 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 ||
    tag(view, 12) !== 'IHDR' ||
    !validChecksum(view, 12, 29)
  )
    return
  const depths: Record<number, number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
  }
  const color = view.getUint8(25)
  if (!depths[color]?.includes(view.getUint8(24)) || view.getUint16(26) || view.getUint8(28) > 1) return

  let palette = false
  let data: number | undefined
  let ended = false
  for (let at = 33; at + 12 <= view.byteLength;) {
    const length = view.getUint32(at)
    const start = at + 4
    const name = tag(view, start)
    at += 12 + length
    if (
      at > view.byteLength ||
      !/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(name) ||
      !validChecksum(view, start, at - 4)
    )
      return
    if (name === 'IDAT') {
      if (ended || (color === 3 && !palette)) return
      data = (data ?? 0) + length
      continue
    }
    if (data !== undefined) ended = true
    if (name === 'IEND') {
      if (length || !data || at !== view.byteLength) return
      return { width: view.getUint32(16), height: view.getUint32(20) }
    }
    if (name === 'PLTE') {
      if (palette || ended || color === 0 || color === 4 || !length || length > 768 || length % 3) return
      palette = true
    } else if (name[0] <= 'Z' || name === 'acTL' || name === 'fcTL' || name === 'fdAT') return
  }
}

function jpeg(bytes: Uint8Array, view: DataView): Size | undefined {
  let size: Size | undefined
  let scans = 0
  let at = 2
  while (at < bytes.length) {
    if (bytes[at++] !== 0xff) return
    while (bytes[at] === 0xff) at++
    const marker = bytes[at++]
    if (marker === 0xd9) return scans && at === bytes.length ? size : undefined
    if (at + 2 > bytes.length) return
    const length = view.getUint16(at)
    if (length < 2 || at + length > bytes.length) return

    if (marker >= 0xc0 && marker <= 0xc2) {
      if (size || length < 11 || bytes[at + 2] !== 8 || length !== 8 + 3 * bytes[at + 7]) return
      size = { width: view.getUint16(at + 5), height: view.getUint16(at + 3) }
    } else if (marker === 0xda) {
      if (!size || length < 8 || length !== 6 + 2 * bytes[at + 2]) return
      scans++
      at += length
      // Progressive JPEG has several scans. Skip stuffed 0xff bytes and restart markers.
      const start = at
      while (true) {
        at = bytes.indexOf(0xff, at)
        if (at < 0 || at + 1 >= bytes.length) return
        const next = bytes[at + 1]
        if (next !== 0 && (next < 0xd0 || next > 0xd7)) break
        at += 2
      }
      if (at === start) return
      continue
    } else if (!(marker >= 0xe0 && marker <= 0xef) && ![0xc4, 0xdb, 0xdd, 0xfe].includes(marker)) return
    at += length
  }
}

function webp(view: DataView, prepared: boolean): Size | undefined {
  if (view.byteLength < 12 || view.getUint32(4, true) !== view.byteLength - 8 || tag(view, 8) !== 'WEBP')
    return
  let flags = 0
  let extended: Size | undefined
  let size: Size | undefined
  for (let at = 12; at < view.byteLength;) {
    if (at + 8 > view.byteLength) return
    const name = tag(view, at)
    const length = view.getUint32(at + 4, true)
    const start = at + 8
    at = start + length + (length & 1)
    if (at > view.byteLength || (length & 1 && view.getUint8(at - 1))) return
    if (name === 'VP8X') {
      if (start !== 20 || length !== 10) return
      flags = view.getUint32(start, true)
      // Only alpha is retained on normalized output. Reject animation and reserved bits on input.
      if (flags & ~(prepared ? 0x10 : 0x3c)) return
      extended = {
        width: 1 + (view.getUint32(start + 4, true) & 0xffffff),
        height: 1 + (view.getUint32(start + 6, true) >>> 8),
      }
    } else if (name === 'VP8 ') {
      if (
        size ||
        length <= 10 ||
        view.getUint8(start) & 1 ||
        (view.getUint32(start + 2) & 0xffffff) !== 0x9d012a
      )
        return
      size = {
        width: view.getUint16(start + 6, true) & 0x3fff,
        height: view.getUint16(start + 8, true) & 0x3fff,
      }
    } else if (name === 'VP8L') {
      if (size || length <= 5 || view.getUint8(start) !== 0x2f) return
      const packed = view.getUint32(start + 1, true)
      if (packed >>> 29) return
      size = { width: 1 + (packed & 0x3fff), height: 1 + ((packed >>> 14) & 0x3fff) }
      if (packed & 0x10000000) flags &= ~0x10
    } else {
      const flag = webpFlags[name]
      if (!(flags & flag) || !length || (flag >= 0x10 && size)) return
      flags &= ~flag
      if (name === 'ALPH' && (at + 8 > view.byteLength || tag(view, at) !== 'VP8 ')) return
    }
  }
  if (flags || (extended && (extended.width !== size?.width || extended.height !== size?.height))) return
  return size
}

// Bound allocation before invoking the browser decoder. The decoder still validates
// the compressed pixel data and the renderer checks its reported dimensions.
function inspect(bytes: Uint8Array, prepared: boolean): Wallpaper | undefined {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 12 ||
    bytes.length > (prepared ? MAX_PREPARED_BYTES : MAX_WALLPAPER_BYTES)
  )
    return
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let size: Size | undefined
  let type: Wallpaper['type']
  if (tag(view, 0) === 'RIFF') {
    type = 'image/webp'
    size = webp(view, prepared)
  } else if (!prepared && view.getUint32(0) === 0x89504e47) {
    type = 'image/png'
    size = png(view)
  } else if (!prepared && view.getUint16(0) === 0xffd8) {
    type = 'image/jpeg'
    size = jpeg(bytes, view)
  } else return
  const limit = prepared ? MAX_PREPARED_SIDE : 8192
  if (
    !size ||
    !size.width ||
    !size.height ||
    size.width > limit ||
    size.height > limit ||
    size.width * size.height > 24_000_000
  )
    return
  return { ...size, type }
}

export function inspectWallpaper(bytes: Uint8Array) {
  return inspect(bytes, false)
}

// Chromium may attach an sRGB profile to a fresh canvas encoding. Remove only
// this first ICCP chunk. The storage validator still rejects metadata of any kind.
export function stripCanvasProfile(bytes: Uint8Array) {
  if (inspectWallpaper(bytes)?.type !== 'image/webp' || bytes.length < 38) return bytes
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (tag(view, 12) !== 'VP8X' || !(bytes[20] & 0x20) || tag(view, 30) !== 'ICCP') return bytes
  const length = view.getUint32(34, true)
  const start = 38 + length + (length & 1)
  const keep = bytes[20] === 0x20 ? 12 : 30
  const out = new Uint8Array(keep + bytes.length - start)
  out.set(bytes.subarray(0, keep))
  out.set(bytes.subarray(start), keep)
  if (keep === 30) out[20] &= ~0x20
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

export function isPreparedWallpaper(bytes: Uint8Array) {
  return !!inspect(bytes, true)
}
