import { randomUUID } from 'node:crypto'
import {
  maxSavedTabs as limit,
  spaceIcons,
  webURL,
  type SavedPage,
  type SavedSession,
  type SpaceMeta,
  type Split,
  type TabGroup,
} from './shared.ts'
import { spaceName, validPosition } from './sessions.ts'
import { readTabGroups, tidyGroups } from './tab-groups.ts'
import { uniqueGroupName } from './group-actions.ts'
import { isTheme, isThemeId } from './theme-model.ts'
import { clampRatio } from './workspace.ts'

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export function sessionName(raw: unknown) {
  if (typeof raw !== 'string' || /[\p{Cc}\p{Bidi_Control}]/u.test(raw)) return ''
  const name = raw.trim().replace(/\s+/gu, ' ').toWellFormed()
  return name.length <= 60 ? name : ''
}

function sourceSpace(raw: SpaceMeta): SpaceMeta | undefined {
  const name = spaceName(raw?.name)
  if (
    !name ||
    typeof raw.id !== 'string' ||
    !/^[a-z0-9-]{1,64}$/.test(raw.id) ||
    raw.id === 'private' ||
    !spaceIcons.includes(raw.icon) ||
    (!isTheme(raw.theme, []) && !isThemeId(raw.theme))
  )
    return
  // A restored Space starts with its own default history and sleep settings.
  return { id: raw.id, name, icon: raw.icon, theme: raw.theme }
}

function titleText(text: string) {
  return text
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
    .trim()
    .slice(0, 256)
    .toWellFormed()
}

// Parse the whole record, rejecting broken links and missing members rather than
// silently overwriting a damaged session with a partial copy on the next rename.
export function readSavedSession(raw: unknown): SavedSession | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const data = raw as SavedSession
  const { id, time, active, split } = data
  const name = sessionName(data.name)
  const space = sourceSpace(data.space)
  if (
    !name ||
    !space ||
    typeof id !== 'string' ||
    !uuid.test(id) ||
    !Number.isSafeInteger(time) ||
    time <= 0 ||
    time > 8640000000000000 ||
    !Array.isArray(data.pages) ||
    !data.pages.length ||
    data.pages.length > limit ||
    !Array.isArray(data.tabGroups) ||
    data.tabGroups.length > data.pages.length
  )
    return
  const tabGroups = readTabGroups(data.tabGroups)
  if (
    tabGroups.length !== data.tabGroups.length ||
    data.tabGroups.some((g) => typeof g.collapsed !== 'boolean')
  )
    return
  const groups = new Set(tabGroups.map((g) => g.id))
  const ids = new Set<number>()
  const pages: SavedPage[] = []
  for (const item of data.pages) {
    if (
      !item ||
      !Number.isSafeInteger(item.id) ||
      item.id <= 0 ||
      ids.has(item.id) ||
      typeof item.url !== 'string' ||
      !webURL(item.url) ||
      typeof item.title !== 'string' ||
      item.title.length > 256 ||
      typeof item.muted !== 'boolean' ||
      typeof item.pinned !== 'boolean'
    )
      return
    const { url, muted, pinned, group, parent } = item
    const position = validPosition(item.position)
    if (item.position !== undefined && !position) return
    if (group !== undefined && (pinned || !groups.has(group))) return
    if (parent !== undefined && (!Number.isSafeInteger(parent) || parent <= 0 || parent >= item.id)) return
    ids.add(item.id)
    pages.push({
      id: item.id,
      url,
      title: titleText(item.title) || new URL(url).hostname,
      pinned,
      muted,
      ...(group ? { group } : {}),
      ...(parent ? { parent } : {}),
      ...(position ? { position } : {}),
    })
  }
  if (!ids.has(active) || pages.some((page) => page.parent !== undefined && !ids.has(page.parent))) return
  if (
    split !== null &&
    (!Array.isArray(split?.ids) ||
      split.ids.length !== 2 ||
      split.ids[0] === split.ids[1] ||
      !ids.has(split.ids[0]) ||
      !ids.has(split.ids[1]) ||
      clampRatio(split.ratio) !== split.ratio)
  )
    return
  tidyGroups(pages, tabGroups)
  if (tabGroups.length !== groups.size) return
  return {
    id,
    name,
    time,
    space,
    pages,
    tabGroups,
    active,
    split: split ? { ids: [...split.ids], ratio: split.ratio } : null,
  }
}

type Layout = Pick<SavedSession, 'pages' | 'tabGroups' | 'active' | 'split'>
type SourcePage = SavedPage & { home?: boolean; error?: string }
export type SessionSource = {
  space: SpaceMeta
  pages: SourcePage[]
  active: number
  tabGroups: TabGroup[]
  split: Split | null
}

export function selection<T extends { id: number }>(pages: T[], ids: number[]): T[] | undefined {
  if (!Array.isArray(ids) || !ids.length || ids.length > limit) return
  const selected = new Set(ids)
  if (selected.size !== ids.length) return
  const matches = pages.filter((page) => selected.has(page.id))
  return matches.length === ids.length ? matches : undefined
}

// Keep visual order even if the user ticks items in a different order.
function subset(source: Layout, selected: SavedPage[]): Layout {
  const include = new Set(selected.map((p) => p.id))
  const pages = selected.map(({ id, url, title, parent, pinned, muted, group, position }) => ({
    id,
    url,
    title: titleText(title),
    pinned,
    muted,
    group,
    position: validPosition(position),
    parent: parent && include.has(parent) ? parent : undefined,
  }))
  const tabGroups = source.tabGroups.map((g) => ({ ...g }))
  tidyGroups(pages, tabGroups)
  const split = source.split?.ids.every((id) => include.has(id)) ? source.split : null
  const active = include.has(source.active) ? source.active : (split?.ids[0] ?? pages[0].id)
  return { pages, tabGroups, active, split }
}

export function saveSelection(source: SessionSource, ids: number[], name: string, id: string = randomUUID()) {
  const selected = selection(source.pages, ids)
  if (!selected || selected.some((p) => p.home || p.error || !p.url)) return
  return readSavedSession({ id, name, time: Date.now(), space: source.space, ...subset(source, selected) })
}

// Allocate numeric IDs in creation order, independently of display order.
// This keeps parent IDs smaller than their children across startup restores.
export function reopenSelection(
  source: SavedSession,
  ids: number[],
  start: number,
  appendTo?: TabGroup[],
): Layout | undefined {
  const selected = selection(source.pages, ids)
  if (
    !selected ||
    !Number.isSafeInteger(start) ||
    start < 1 ||
    !Number.isSafeInteger(start + selected.length)
  )
    return
  const layout = subset(source, selected)
  const numbers = new Map([...ids].sort((a, b) => a - b).map((id, i) => [id, start + i]))
  const groupIds = new Map<string, string>()
  const names = [...(appendTo ?? [])]
  for (const group of layout.tabGroups) {
    const id = randomUUID()
    groupIds.set(group.id, id)
    group.id = id
    group.name = uniqueGroupName(group.name, names)
    names.push(group)
  }
  for (const page of layout.pages) {
    page.id = numbers.get(page.id)!
    if (page.parent) page.parent = numbers.get(page.parent)
    if (page.group) page.group = groupIds.get(page.group)
    if (appendTo) delete page.position
  }
  const split = appendTo ? null : layout.split
  return {
    ...layout,
    active: numbers.get(layout.active)!,
    split: split
      ? { ids: [numbers.get(split.ids[0])!, numbers.get(split.ids[1])!], ratio: split.ratio }
      : null,
  }
}
