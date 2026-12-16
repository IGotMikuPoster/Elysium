import { navigationSnapshot } from './memory-model.ts'
import { webURL, type Link } from './shared.ts'

export type TrailDirection = 'all' | 'back' | 'forward'
export type TrailRequest = { index: number; target: 'current' | 'new' | 'background' | 'split' }
export type TrailSnapshot = {
  id: string
  entries: (Link & { index: number })[]
  current: number
  total: number
  home: boolean
  direction: TrailDirection
}

type History = {
  length(): number
  getActiveIndex(): number
  getEntryAtIndex(index: number): (Link & { pageState?: string }) | null
}

const maxEntries = 100
const maxChars = 256 * 1024
// Limit native reads even if the history contains many unavailable entries.
const maxReads = 2 * maxEntries

export function readTrail(
  history: History | null | undefined,
  id: string,
  home: boolean,
  direction: TrailDirection,
): TrailSnapshot {
  const trail: TrailSnapshot = { id, entries: [], current: -1, total: 0, home, direction }
  if (!history) return trail
  try {
    const total = history.length()
    if (!Number.isSafeInteger(total) || total < 1) return trail
    trail.total = total
    const current = history.getActiveIndex()
    if (!Number.isSafeInteger(current) || current < 0 || current >= total) return trail
    trail.current = current
  } catch {
    return trail
  }

  const { entries, current, total } = trail
  const limit = Math.min(total, maxReads)
  let room = maxChars
  let reads = 0
  const collect = (index: number) => {
    if (index < 0 || index >= total || reads >= limit || entries.length >= maxEntries) return
    reads++
    try {
      // Only these two fields may leave the main process. Serialized state
      // can contain form values from a previous page.
      const entry = history.getEntryAtIndex(index)
      if (!entry || typeof entry.url !== 'string') return
      const { url } = entry
      const parsed = webURL(url)
      if (!parsed) return
      const label = typeof entry.title === 'string' ? entry.title.trim() : ''
      const title = (label || parsed.host).slice(0, 256).trimEnd().toWellFormed()
      if (url.length + title.length > room) return
      room -= url.length + title.length
      entries.push({ index, url, title })
    } catch {
      // Chromium can drop an entry while the tab is changing.
    }
  }

  collect(current)
  for (let distance = 1; reads < limit && entries.length < maxEntries && room > 0; distance++) {
    collect(current - distance)
    collect(current + distance)
  }
  entries.sort((a, b) => a.index - b.index)
  return trail
}

function restoreHistory(trail: TrailSnapshot, index: number, includeForward: boolean) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= trail.total) return
  const { entries } = trail
  const selected = entries.findIndex((entry) => entry.index === index)
  if (selected < 0) return
  // Stop at holes in the native history, then apply the same link-only
  // restore limits as sleeping tabs. A branch has no forward entries.
  let start = selected
  let end = selected
  while (start > 0 && entries[start - 1].index + 1 === entries[start].index) start--
  if (includeForward) {
    while (end + 1 < entries.length && entries[end].index + 1 === entries[end + 1].index) end++
  }
  return navigationSnapshot(entries.slice(start, end + 1), selected - start, entries[selected].url)
}

export function branchHistory(trail: TrailSnapshot, index: number) {
  return restoreHistory(trail, index, false)
}

export function duplicateHistory(trail: TrailSnapshot) {
  return restoreHistory(trail, trail.current, true)
}

export function validTrailRequest(trail: TrailSnapshot, value: unknown): value is TrailRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (
    Reflect.ownKeys(value).length !== 2 ||
    !Object.hasOwn(value, 'index') ||
    !Object.hasOwn(value, 'target')
  )
    return false
  const { index, target } = value as Record<string, unknown>
  return (
    Number.isSafeInteger(index) &&
    (target === 'current' || target === 'new' || target === 'background' || target === 'split') &&
    trail.entries.some((entry) => entry.index === index)
  )
}
