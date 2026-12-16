import { webURL, type Link, type MemoryRow, type MemoryStatus, type SleepMinutes } from './shared.ts'

export function isSleepMinutes(value: unknown): value is SleepMinutes {
  return value === 0 || value === 15 || value === 30 || value === 60 || value === 120
}

export function readSleepMinutes(raw: unknown): SleepMinutes {
  return isSleepMinutes(raw) ? raw : 0
}

export type MemoryInput = {
  id: number
  url: string
  lastActive: number
  home: boolean
  parked: boolean
  active: boolean
  split: boolean
  pinned: boolean
  siteAwake?: boolean
  keepAwake: boolean
  playing: boolean
  download: boolean
  edited: boolean
  loading: boolean
  unavailable: boolean
  closing: boolean
}

function status(tab: MemoryInput): MemoryStatus {
  if (tab.closing) return 'closing'
  if (tab.parked) return 'sleeping'
  if (tab.active) return 'current'
  if (tab.split) return 'split'
  if (tab.home) return 'new'
  if (tab.unavailable || typeof tab.url !== 'string' || !webURL(tab.url)) return 'unavailable'
  if (tab.pinned) return 'pinned'
  if (tab.siteAwake) return 'site'
  if (tab.keepAwake) return 'kept'
  if (tab.download) return 'download'
  if (tab.playing) return 'playing'
  if (tab.edited) return 'edited'
  if (tab.loading) return 'loading'
  return 'ready'
}

export function memoryRow(tab: MemoryInput, now: number): MemoryRow {
  const idleMinutes =
    !tab.active &&
    !tab.split &&
    Number.isFinite(now) &&
    Number.isFinite(tab.lastActive) &&
    tab.lastActive >= 0
      ? Math.max(0, Math.floor((now - tab.lastActive) / 60_000))
      : 0
  return { id: tab.id, status: status(tab), idleMinutes, keepAwake: tab.keepAwake }
}

export function dueForSleep(row: MemoryRow, minutes: SleepMinutes): boolean {
  return (
    row.status === 'ready' &&
    !row.keepAwake &&
    isSleepMinutes(minutes) &&
    minutes > 0 &&
    Number.isSafeInteger(row.idleMinutes) &&
    row.idleMinutes >= minutes
  )
}

type Entry = Link & { pageState?: string }
const maxEntries = 50
const maxChars = 65_536

// Keep only links. Chromium's serialized page state can include form data.
function copyLink(entry: Entry): Link | undefined {
  if (!entry) return
  const { url, title } = entry
  if (typeof url !== 'string' || typeof title !== 'string') return
  const parsed = webURL(url)
  if (!parsed) return
  return { url, title: title.slice(0, 256).trim().toWellFormed() || parsed.host.slice(0, 256) }
}

export function navigationSnapshot(
  entries: readonly Entry[],
  index: number,
  expectedURL: string,
): { entries: Link[]; index: number } | undefined {
  if (!Array.isArray(entries) || !Number.isInteger(index) || index < 0 || index >= entries.length) return
  const current = copyLink(entries[index])
  if (!current || current.url !== expectedURL) return

  // Grow in both directions from the current page. Never bridge a missing or
  // unsafe entry, and give any unused capacity to the other direction.
  const back: Link[] = []
  const forward: Link[] = []
  let room = maxChars - current.url.length - current.title.length
  function append(stack: Link[], position: number) {
    if (position < 0 || position >= entries.length || back.length + forward.length + 1 >= maxEntries)
      return false
    const link = copyLink(entries[position])
    if (!link || link.url.length + link.title.length > room) return false
    room -= link.url.length + link.title.length
    stack.push(link)
    return true
  }
  let canGoBack = true
  let canGoForward = true
  for (let offset = 1; canGoBack || canGoForward; offset++) {
    if (canGoBack) canGoBack = append(back, index - offset)
    if (canGoForward) canGoForward = append(forward, index + offset)
  }
  return { entries: [...back.reverse(), current, ...forward], index: back.length }
}
