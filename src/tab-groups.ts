import { tabColors, webURL, type TabGroup } from './shared.ts'
import { moveTab } from './workspace.ts'

type Page = { id: number; pinned: boolean; group?: string }

export function groupName(input: unknown): string {
  if (typeof input !== 'string' || /[\p{Cc}\p{Bidi_Control}]/u.test(input)) return ''
  const name = input.trim().replace(/\s+/gu, ' ')
  return name.length <= 36 ? name : ''
}

export function readTabGroups(raw: unknown): TabGroup[] {
  if (!Array.isArray(raw)) return []
  const groups = new Map<string, TabGroup>()
  for (const entry of raw) {
    const name = groupName(entry?.name)
    if (
      !name ||
      typeof entry.id !== 'string' ||
      !/^[a-z0-9-]{1,64}$/.test(entry.id) ||
      groups.has(entry.id) ||
      !tabColors.includes(entry.color)
    )
      continue
    groups.set(entry.id, { id: entry.id, name, color: entry.color, collapsed: entry.collapsed === true })
  }
  return [...groups.values()]
}

// Each block occupies its first member's position. Numeric IDs represent single tabs
// and string IDs represent groups. Reuse the live page objects throughout.
function order<T extends Page>(pages: T[], groups: TabGroup[], release?: Set<number>) {
  const metadata = new Map(groups.map((group) => [group.id, group]))
  const blocks = new Map<number | string, T[]>()
  let index = 0
  for (const page of pages) {
    if (!page.group || page.pinned || !metadata.has(page.group)) delete page.group
    if (page.pinned) {
      pages[index++] = page
      continue
    }
    const key = page.group ?? page.id
    if (!blocks.has(key)) blocks.set(key, [])
    blocks.get(key)!.push(page)
  }

  groups.length = 0
  for (const [key, block] of blocks) {
    const start = index
    for (const page of block) if (!page.group || !release?.has(page.id)) pages[index++] = page
    if (typeof key === 'number') continue
    if (index > start) groups.push(metadata.get(key)!)
    // Released tabs stay together immediately after the rest of their original group.
    if (release)
      for (const page of block) {
        if (!release.has(page.id)) continue
        delete page.group
        pages[index++] = page
      }
  }
}

export function tidyGroups<T extends Page>(pages: T[], groups: TabGroup[]): void {
  order(pages, groups)
}

export function assignGroup<T extends Page>(
  pages: T[],
  groups: TabGroup[],
  ids: number[],
  group?: string,
): boolean {
  if (!Array.isArray(ids) || !ids.length || ids.length > pages.length) return false
  if (group !== undefined && !groups.some((item) => item.id === group)) return false
  const selected = new Set(ids)
  const moving = pages.filter((page) => selected.has(page.id))
  if (selected.size !== ids.length || moving.length !== ids.length || moving.some((page) => page.pinned))
    return false

  if (group === undefined) {
    order(pages, groups, selected)
    return true
  }

  // An existing group keeps its original position, even when adding earlier tabs.
  // Existing members in the selection also keep their places.
  if (pages.some((page) => page.group === group)) {
    let index = 0
    for (const page of pages) if (!selected.has(page.id) || page.group === group) pages[index++] = page
    for (const page of moving) if (page.group !== group) pages[index++] = page
  }
  for (const page of moving) page.group = group
  tidyGroups(pages, groups)
  return true
}

export function reorderGrouped<T extends Page>(
  pages: T[],
  groups: TabGroup[],
  from: number,
  to: number,
): void {
  if (from === to) return
  const source = pages.find((page) => page.id === from)
  const target = pages.find((page) => page.id === to)
  if (!source || !target) return
  if (!source.pinned && !target.pinned && target.group) source.group = target.group
  else delete source.group
  moveTab(pages, from, to)
  tidyGroups(pages, groups)
}

export function siteGroups(pages: readonly (Page & { url: string; home?: boolean })[]) {
  const sites = new Map<string, number[]>()
  for (const page of pages) {
    if (page.pinned || page.group || page.home || typeof page.url !== 'string') continue
    const host = webURL(page.url)?.hostname
    if (!host) continue
    if (!sites.has(host)) sites.set(host, [])
    sites.get(host)!.push(page.id)
  }
  return [...sites].filter(([, ids]) => ids.length >= 2).map(([host, ids]) => ({ host, ids }))
}
