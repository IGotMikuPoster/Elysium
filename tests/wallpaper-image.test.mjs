import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { themeColors, validateTheme } from '../src/theme-model.ts'
import {
  inspectWallpaper,
  stripCanvasProfile,
  isPreparedWallpaper,
  MAX_PREPARED_BYTES,
  MAX_WALLPAPER_BYTES,
} from '../src/wallpaper-image.ts'
import { prepareWallpaper, wallpaperPalette } from '../src/wallpaper-prepare.ts'

// Small container fixtures for the pre-decode checks. Only the renderer decodes pixels.
const hex = (text) => Buffer.from(text, 'hex')
const u32 = (n, little = false) => {
  const bytes = Buffer.alloc(4)
  new DataView(bytes.buffer).setUint32(0, n, little)
  return bytes
}
function pngChunk(name, data = Buffer.alloc(0)) {
  const chunk = Buffer.concat([Buffer.from(name), data])
  return Buffer.concat([u32(data.length), chunk, u32(crc32(chunk))])
}
function png(w, h, ...extra) {
  return Buffer.concat([
    hex('89504e470d0a1a0a'),
    pngChunk('IHDR', Buffer.concat([u32(w), u32(h), hex('0806000000')])),
    pngChunk('IDAT', hex('789c6300010000050001')),
    ...extra,
    pngChunk('IEND'),
  ])
}
function jpeg(progressive = false) {
  const scan = 'ffda0008010100003f0001ff00ffd102'
  return hex(
    'ffd8ffe10004ffdaff' +
      (progressive ? 'c2' : 'c0') +
      '000b080002000301011100' +
      scan.repeat(progressive ? 2 : 1) +
      'ffd9',
  )
}
function chunk(name, data) {
  return Buffer.concat([Buffer.from(name), u32(data.length, true), data, Buffer.alloc(data.length & 1)])
}
function webp(...chunks) {
  const data = Buffer.concat([Buffer.from('WEBP'), ...chunks])
  return Buffer.concat([Buffer.from('RIFF'), u32(data.length, true), data])
}
const header = (flags) => chunk('VP8X', Buffer.from([flags, 0, 0, 0, 2, 0, 0, 1, 0, 0]))
const frame = chunk('VP8 ', hex('1000009d012a030002000000'))
const lossless = chunk('VP8L', hex('2f0240000000'))

test('preflight recognizes still images in byte views, including progressive JPEG and WebP with alpha', () => {
  const alpha = webp(header(16), chunk('ALPH', Buffer.alloc(7)), frame)
  for (const [type, bytes] of [
    ['image/png', png(3, 2)],
    ['image/jpeg', jpeg()],
    ['image/jpeg', jpeg(true)],
    ['image/webp', webp(frame)],
    ['image/webp', webp(lossless)],
    ['image/webp', alpha],
  ]) {
    const padded = Buffer.concat([hex('00'), bytes, hex('00')]).subarray(1, -1)
    assert.deepEqual(inspectWallpaper(padded), { type, width: 3, height: 2 })
    assert.equal(isPreparedWallpaper(padded), type === 'image/webp')
    for (let i = 0; i < bytes.length; i++) assert.equal(inspectWallpaper(bytes.subarray(0, i)), undefined)
    assert.equal(inspectWallpaper(Buffer.concat([bytes, hex('00')])), undefined)
  }
})

test('animation markers, inconsistent headers, malformed segments and other formats are rejected', () => {
  const damaged = png(3, 2)
  damaged[32] ^= 1
  for (const bytes of [
    damaged,
    Buffer.from('GIF89a'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    ...['acTL', 'fcTL', 'fdAT', 'IHDR'].map((name) => png(3, 2, pngChunk(name))),
    hex('ffd8ffe1ffff00000000ffd9'),
    Buffer.concat([jpeg(), jpeg()]),
    webp(header(2), frame),
    webp(frame, chunk('ANMF', hex('00'))),
    webp(chunk('ANIM', hex('00')), frame),
    webp(header(0), chunk('VP8L', hex('2f0000000000'))),
    webp(frame, frame),
    webp(chunk('VP8 ', Buffer.alloc(32))),
    webp(chunk('VP8L', hex('2f0240002000'))),
    webp(Buffer.from('VP8L'), u32(0xffffffff, true)),
  ])
    assert.equal(inspectWallpaper(bytes), undefined)
})

test('only metadata-free WebP is accepted for storage', () => {
  for (const [name, flag] of [
    ['ICCP', 32],
    ['EXIF', 8],
    ['XMP ', 4],
  ]) {
    const metadata = chunk(name, Buffer.from('private'))
    const bytes = name === 'ICCP' ? webp(header(flag), metadata, frame) : webp(header(flag), frame, metadata)
    assert.ok(inspectWallpaper(bytes))
    assert.equal(isPreparedWallpaper(bytes), false)
  }
  assert.equal(isPreparedWallpaper(webp(frame, chunk('JUNK', hex('ff')))), false)
})

test('canvas profile removal keeps transparent pixels and rejects additional metadata', () => {
  const profile = chunk('ICCP', Buffer.from('abc'))
  const alpha = chunk('ALPH', hex('000000'))
  for (const [input, output] of [
    [webp(header(32), profile, frame), webp(frame)],
    [webp(header(48), profile, alpha, frame), webp(header(16), alpha, frame)],
  ]) {
    const cleaned = stripCanvasProfile(input)
    assert.deepEqual(Buffer.from(cleaned), output)
    assert.ok(isPreparedWallpaper(cleaned))
  }
  const exif = webp(header(40), profile, frame, chunk('EXIF', hex('01')))
  assert.equal(isPreparedWallpaper(stripCanvasProfile(exif)), false)
})

test('input and storage limits apply independently at their boundaries', () => {
  assert.ok(inspectWallpaper(png(8192, 1)))
  assert.ok(inspectWallpaper(png(6000, 4000)))
  for (const [w, h] of [
    [8193, 1],
    [1, 8193],
    [0, 1],
    [1, 0],
    [6000, 4001],
  ])
    assert.equal(inspectWallpaper(png(w, h)), undefined)
  const bytes = webp(frame)
  bytes.writeUInt16LE(3840, 26)
  assert.ok(isPreparedWallpaper(bytes))
  bytes.writeUInt16LE(3841, 26)
  assert.ok(inspectWallpaper(bytes))
  assert.equal(isPreparedWallpaper(bytes), false)
  const buffer = Buffer.alloc(MAX_WALLPAPER_BYTES + 2)
  webp(frame).copy(buffer)
  for (const size of [MAX_PREPARED_BYTES, MAX_WALLPAPER_BYTES]) {
    const accepts = size === MAX_PREPARED_BYTES ? isPreparedWallpaper : inspectWallpaper
    for (const extra of [0, 2]) {
      buffer.writeUInt32LE(size + extra - 8, 4)
      buffer.writeUInt32LE(size + extra - 20, 16)
      assert.equal(!!accepts(buffer.subarray(0, size + extra)), extra === 0)
    }
  }
})

test('palette favors a visible hue over neutral backgrounds and ignores transparent pixels', () => {
  const red = [255, 0, 0, 255]
  const transparent = [0, 0, 255, 0]
  for (const [shade, tone] of [
    [255, 'light'],
    [10, 'dark'],
  ]) {
    const background = Array(10).fill([shade, shade, shade, 255])
    const pixels = new Uint8ClampedArray([...background, red, transparent, transparent].flat())
    const palette = wallpaperPalette(pixels)
    assert.ok(validateTheme({ name: 'Local', ...palette }, []).draft)
    assert.equal(themeColors(palette).tone, tone)
    assert.equal(themeColors(palette).accent, palette.accent)
    assert.ok(palette.glow.slice(1, 3) > palette.glow.slice(5, 7))
  }
  assert.equal(themeColors(wallpaperPalette(new Uint8ClampedArray(transparent))).tone, 'dark')
})

test('renderer respects orientation, retries oversized WebP and releases canvases and bitmaps', async (t) => {
  await assert.rejects(prepareWallpaper(Buffer.alloc(10)), /still PNG/)
  const attempts = []
  const context = {
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray([10, 123, 241, 255]) }),
  }
  const canvas = {
    getContext: () => context,
    toBlob(done, type, quality) {
      attempts.push([this.width, this.height, type, quality])
      if (attempts.length < 3) return done({ size: MAX_PREPARED_BYTES + 1, type })
      const output = webp(frame)
      output.writeUInt16LE(this.width, 26)
      output.writeUInt16LE(this.height, 28)
      done(new Blob([output], { type }))
    },
  }
  const bitmap = { width: 3000, height: 6000, close: t.mock.fn() }
  globalThis.document = { createElement: () => canvas }
  globalThis.createImageBitmap = t.mock.fn(async () => bitmap)
  t.after(() => {
    delete globalThis.createImageBitmap
    delete globalThis.document
  })
  const { bytes } = await prepareWallpaper(png(6000, 3000))
  assert.deepEqual(globalThis.createImageBitmap.mock.calls[0].arguments[1], {
    imageOrientation: 'from-image',
  })
  assert.deepEqual(attempts, [
    [1920, 3840, 'image/webp', 0.9],
    [1920, 3840, 'image/webp', 0.8],
    [1280, 2560, 'image/webp', 0.8],
  ])
  assert.ok(isPreparedWallpaper(bytes))
  assert.equal(bitmap.close.mock.callCount(), 1)
  assert.equal(canvas.width + canvas.height, 0)
  await assert.rejects(prepareWallpaper(png(2, 3)), /could not be opened/)
  assert.equal(bitmap.close.mock.callCount(), 2)
  canvas.toBlob = (done) => done(null)
  await assert.rejects(prepareWallpaper(png(6000, 3000)), /could not be opened/)
  assert.equal(bitmap.close.mock.callCount(), 3)
  assert.equal(canvas.width + canvas.height, 0)
})
