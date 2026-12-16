import type { Palette } from './shared.ts'
import { presets, themeColors } from './theme-model.ts'
import {
  inspectWallpaper,
  stripCanvasProfile,
  isPreparedWallpaper,
  MAX_PREPARED_BYTES,
  MAX_PREPARED_SIDE,
} from './wallpaper-image.ts'

// Favor recurring, colorful details even in a mostly gray or white photo.
// Group shades by hue so shadows and highlights contribute to the same color.
export function wallpaperPalette(pixels: Uint8ClampedArray): Palette {
  const hues = Array.from({ length: 24 }, () => ({ score: 0, rgb: [0, 0, 0] }))
  let brightness = 0
  let total = 0
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      alpha = pixels[i + 3]
    if (!alpha) continue
    brightness += alpha * (0.2126 * r + 0.7152 * g + 0.0722 * b)
    total += alpha
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    if (chroma < 20) continue
    const angle = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
    const hue = hues[(Math.round((angle * hues.length) / (2 * Math.PI)) + hues.length) % hues.length]
    const weight = alpha * chroma ** 2
    hue.score += weight
    for (let j = 0; j < 3; j++) hue.rgb[j] += weight * pixels[i + j]
  }
  const light = brightness > 168 * total
  const best = hues.reduce((a, b) => (a.score >= b.score ? a : b))
  if (!best.score)
    return light ? { base: '#f5f6f7', accent: '#495362', glow: '#a2adb9' } : { ...presets.Graphite }
  const low = Math.min(...best.rgb)
  const range = Math.max(...best.rgb) - low
  const shade = (min: number, max: number) =>
    '#' +
    best.rgb
      .map((v) =>
        Math.round(min + ((max - min) * (v - low)) / range)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  const base = light ? shade(237, 255) : shade(12, 31)
  const glow = light ? shade(117, 250) : shade(31, 212)
  const accent = light ? shade(16, 123) : shade(123, 255)
  return { base, glow, accent: themeColors({ base, glow, accent }).accent }
}

export async function prepareWallpaper(bytes: Uint8Array): Promise<{ bytes: Uint8Array; palette: Palette }> {
  const info = inspectWallpaper(bytes)
  if (!info)
    throw new Error('Choose a still PNG, JPEG or WebP up to 16 MB, 24 megapixels and 8192 pixels per side.')
  const canvas = document.createElement('canvas')
  let bitmap: ImageBitmap | undefined
  try {
    const source = new Blob([new Uint8Array(bytes)], { type: info.type })
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
    const { width, height } = bitmap
    // Applying the camera orientation can swap the dimensions.
    if (
      !(width === info.width && height === info.height) &&
      !(width === info.height && height === info.width)
    )
      throw new Error()
    canvas.width = canvas.height = 48
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, 48, 48)
    const palette = wallpaperPalette(context.getImageData(0, 0, 48, 48).data)

    // Re-encode pixels only. Lower quality first to retain the full resolution on large screens.
    for (const [limit, quality] of [
      [MAX_PREPARED_SIDE, 0.9],
      [MAX_PREPARED_SIDE, 0.8],
      [2560, 0.8],
      [1600, 0.8],
    ]) {
      const scale = Math.min(1, limit / Math.max(width, height))
      const w = Math.max(1, Math.round(width * scale))
      const h = Math.max(1, Math.round(height * scale))
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w
        canvas.height = h
        context.imageSmoothingQuality = 'high'
        context.drawImage(bitmap, 0, 0, w, h)
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
      if (!blob || blob.type !== 'image/webp') throw new Error()
      if (blob.size > MAX_PREPARED_BYTES) continue
      const output = stripCanvasProfile(new Uint8Array(await blob.arrayBuffer()))
      if (!isPreparedWallpaper(output)) throw new Error()
      return { bytes: output, palette }
    }
  } catch {
    throw new Error('This image could not be opened or converted. Try another PNG, JPEG or WebP.')
  } finally {
    bitmap?.close()
    canvas.width = canvas.height = 0
  }
  throw new Error('This image is still too large after resizing. Try a smaller image.')
}
