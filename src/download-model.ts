import type { Download } from './shared.ts'

export const downloadFilters = ['All', 'Active', 'Completed', 'Stopped'] as const
export type DownloadFilter = (typeof downloadFilters)[number]

export function activeDownload(item: Download) {
  return item.state === 'progressing' || item.state === 'paused' || item.state === 'interrupted'
}

function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export function filterDownloads(items: readonly Download[], filter: DownloadFilter, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    if (filter === 'Active' && !activeDownload(item)) return false
    if (filter === 'Completed' && item.state !== 'completed') return false
    if (filter === 'Stopped' && item.state !== 'failed' && item.state !== 'cancelled') return false
    if (!words.length) return true
    const text = fold(item.file + ' ' + item.host)
    return words.every((word) => text.includes(word))
  })
}

const extensions = {
  Archive: 'zip rar 7z tar gz tgz bz2 xz zst iso cab',
  Video: 'mp4 mkv mov m4v avi webm mpg mpeg wmv',
  Audio: 'mp3 m4a ogg oga opus wav aac flac wma aiff',
  Image: 'jpg jpeg png gif svg webp avif bmp ico tiff tif heic heif',
  Document: 'txt pdf md rtf csv doc docx odt xls xlsx ods ppt pptx odp epub',
  Code: 'html htm css js jsx ts tsx mjs cjs json xml yaml yml py java c h cpp cs go rs sql',
  App: 'exe msi msix msixbundle appx appxbundle apk dmg pkg deb rpm jar bat cmd ps1',
}
type Kind = keyof typeof extensions
const kinds = new Map<string, Kind>()
for (const kind of Object.keys(extensions) as Kind[]) {
  for (const suffix of extensions[kind].split(' ')) kinds.set(suffix, kind)
}

export function fileKind(filename: string): Kind | 'Other' {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0) return 'Other'
  return kinds.get(filename.slice(dot + 1).toLowerCase()) ?? 'Other'
}

const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  let unit = 0
  let value = Math.round(bytes)
  // Promote values that would round up to "1024 KB" and similar boundaries.
  while (Math.round(value * 10) / 10 >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return Math.round(value * 10) / 10 + ' ' + units[unit]
}

export function progressPercent(received: number, total: number) {
  if (!Number.isFinite(received) || !Number.isFinite(total) || received <= 0 || total <= 0) return 0
  if (received >= total) return 100
  return Math.min(99, Math.round((received / total) * 100))
}

export function remainingTime({ state, total, received, speed }: Download) {
  if (state !== 'progressing' || speed <= 0 || received < 0 || total <= received) return ''
  const seconds = Math.ceil((total - received) / speed)
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return ''
  if (seconds < 60) return seconds + ' sec left'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes + ' min left'
  const rest = minutes % 60
  return Math.floor(minutes / 60) + ' hr' + (rest ? ' ' + rest + ' min' : '') + ' left'
}
