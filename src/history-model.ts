import { webURL, type HistoryDays, type Link, type Visit } from './shared.ts'

export const maxVisits = 2000
export const maxVisitCount = 1_000_000
export const maxVisitChars = 2_000_000
export type HistoryRange = 'all' | 'today' | 'yesterday' | 'week' | 'month'

export function historyDay(time: number) {
  const date = new Date(time)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i ? 2 : 4, '0'))
    .join('-')
}

// Local days need not be 24 hours long when clocks change.
function midnight(time: number, offset = 0) {
  const date = new Date(time)
  date.setDate(date.getDate() + offset)
  return date.setHours(0, 0, 0, 0)
}

export function pruneVisits(items: readonly Visit[], days: HistoryDays, now: number): Visit[] {
  const start = days ? midnight(now, 1 - days) : -Infinity
  let chars = 0
  const kept: Visit[] = []
  for (const item of items) {
    if (item.time < start) continue
    chars += item.title.length + item.url.length + item.id.length
    if (chars > maxVisitChars || kept.length === maxVisits) break
    kept.push(item)
  }
  // Retain the snapshot when an expiry check finds no changes.
  return kept.length === items.length ? (items as Visit[]) : kept
}

export function recordVisit(items: readonly Visit[], visit: Visit, days: HistoryDays): Visit[] {
  const { url, time } = visit
  const site = webURL(url)
  if (!site || !Number.isSafeInteger(time) || time <= 0 || !Number.isFinite(new Date(time).getTime()))
    return items as Visit[]
  const start = midnight(time)
  const end = midnight(time, 1)
  const previous = items.find((row) => row.url === url && row.time >= start && row.time < end)
  const row: Visit = {
    id: previous?.id ?? visit.id,
    title: visit.title.trim().slice(0, 256) || site.host,
    url,
    time,
    count: Math.min(maxVisitCount, (previous?.count ?? 0) + 1),
  }
  const updated = [row, ...(previous ? items.filter((item) => item !== previous) : items)]
  // Keep the list newest first even if the system clock moved backwards.
  if (updated[1]?.time > time) updated.sort((a, b) => b.time - a.time)
  return pruneVisits(updated, days, time)
}

function fold(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

function searchableAddress(url: string) {
  if (!url.includes('%')) return url
  try {
    return url + ' ' + decodeURIComponent(url)
  } catch {
    return url
  }
}

// Decode and fold a row once while typing. Dropping the row also releases its search text.
const searchIndex = new WeakMap<Visit, Link & { text: string }>()
function visitText(item: Visit) {
  const { title, url } = item
  const cached = searchIndex.get(item)
  if (cached && cached.title === title && cached.url === url) return cached.text
  const text = fold(title + ' ' + searchableAddress(url))
  searchIndex.set(item, { title, url, text })
  return text
}

export function searchVisits(
  items: readonly Visit[],
  query: string,
  range: HistoryRange,
  host: string,
  now: number,
): Visit[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const site = host.toLowerCase()
  const offset = { today: 0, yesterday: -1, week: -6, month: -29 }
  const start = range === 'all' ? -Infinity : midnight(now, offset[range])
  const end = range === 'all' ? Infinity : midnight(now, range === 'yesterday' ? 0 : 1)
  return items.filter((item) => {
    if (item.time < start || item.time >= end) return false
    if (site && webURL(item.url)?.host !== site) return false
    if (!words.length) return true
    const text = visitText(item)
    return words.every((word) => text.includes(word))
  })
}

export function recentLinks(items: readonly Visit[]): Link[] {
  const seen = new Set<string>()
  const links: Link[] = []
  for (const { title, url } of items) {
    if (seen.has(url)) continue
    links.push({ title, url })
    seen.add(url)
  }
  return links
}
