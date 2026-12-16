import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  spaceIcons,
  type CustomTheme,
  webURL,
  type SpaceMeta,
  type Split,
  type TabGroup,
  type Theme,
} from './shared.ts'
import { readSleepMinutes } from './memory-model.ts'
import { isTheme, readCustomThemes } from './theme-model.ts'
import { readTabGroups, tidyGroups } from './tab-groups.ts'
import { clampRatio, type Point } from './workspace.ts'
import { writeAtomic } from './store.ts'
import type { Protector } from './vault.ts'

export type SessionPage = {
  id: number
  url: string
  group?: string
  parent?: number
  pinned: boolean
  muted: boolean
  position?: Point
}
export type SessionLayout = {
  id: string
  pages: SessionPage[]
  tabGroups?: TabGroup[]
  active: number
  split: Split | null
}
export type Catalog = { customThemes: CustomTheme[]; spaces: SpaceMeta[]; current: string; restore: boolean }

export function spaceName(value: unknown) {
  if (typeof value !== 'string') return ''
  const name = value.trim().replace(/\s+/g, ' ')
  return name.length <= 32 && !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name) ? name : ''
}
export function readCatalog(dir: string, theme: Theme): Catalog {
  const fallback: Catalog = {
    customThemes: [],
    spaces: [
      { id: 'personal', name: 'Personal', icon: 'Orbit', theme: isTheme(theme, []) ? theme : 'Amethyst' },
    ],
    current: 'personal',
    restore: false,
  }
  const file = join(dir, 'spaces.json')
  if (!existsSync(file)) return fallback
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    const customThemes = readCustomThemes(data.customThemes)
    fallback.customThemes = customThemes
    if (!Array.isArray(data.spaces)) return fallback
    const ids = new Set<string>()
    const spaces: SpaceMeta[] = []
    for (const entry of data.spaces) {
      const name = spaceName(entry?.name)
      if (
        !name ||
        typeof entry.id !== 'string' ||
        !/^[a-z0-9-]{1,64}$/.test(entry.id) ||
        entry.id === 'private' ||
        ids.has(entry.id) ||
        !spaceIcons.includes(entry.icon)
      )
        continue
      // A damaged or missing palette should never orphan a Space and its saved tabs.
      const sleepMinutes = readSleepMinutes(entry.sleepMinutes)
      spaces.push({
        ...(sleepMinutes ? { sleepMinutes } : {}),
        id: entry.id,
        name,
        icon: entry.icon,
        theme: isTheme(entry.theme, customThemes) ? entry.theme : 'Amethyst',
      })
      ids.add(entry.id)
    }
    if (spaces.length)
      return {
        customThemes,
        spaces,
        current: ids.has(data.current) ? data.current : spaces[0].id,
        restore: data.restore === true,
      }
  } catch {
    /* Leave a damaged catalog untouched until the user next edits a space. */
  }
  return fallback
}

export function validPosition(value?: Point) {
  if (
    value &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Math.abs(value.x) <= 1e6 &&
    Math.abs(value.y) <= 1e6
  )
    return { x: value.x, y: value.y }
}

export function parseLayouts(input: string, catalog: Catalog): SessionLayout[] {
  const raw = JSON.parse(input)
  if (raw?.version !== 1 || !Array.isArray(raw.layouts)) throw new Error('Unsupported session')
  const known = new Set(catalog.spaces.map((space) => space.id))
  const used = new Set<number>()
  const layouts: SessionLayout[] = []
  for (const entry of raw.layouts) {
    if (!entry || entry.id === 'private' || !known.delete(entry.id) || !Array.isArray(entry.pages)) continue
    const pages: SessionPage[] = []
    for (const page of entry.pages) {
      if (
        !page ||
        !Number.isSafeInteger(page.id) ||
        page.id <= 0 ||
        page.id >= Number.MAX_SAFE_INTEGER - 1000000 ||
        used.has(page.id)
      )
        continue
      if (typeof page.url !== 'string' || (page.url && !webURL(page.url))) continue
      used.add(page.id)
      pages.push({
        id: page.id,
        url: page.url,
        ...(typeof page.group === 'string' ? { group: page.group } : {}),
        parent: page.parent,
        pinned: page.pinned === true,
        muted: page.muted === true,
        position: validPosition(page.position),
      })
    }
    if (!pages.length) continue
    // Older v1 sessions have no groups. Reconcile membership after filtering invalid pages.
    const tabGroups = readTabGroups(entry.tabGroups)
    tidyGroups(pages, tabGroups)
    const local = new Set(pages.map((page) => page.id))
    for (const page of pages)
      if (!page.parent || !local.has(page.parent) || page.parent >= page.id) page.parent = undefined
    const ids = entry.split?.ids
    const split: Split | null =
      Array.isArray(ids) && ids.length === 2 && local.has(ids[0]) && local.has(ids[1]) && ids[0] !== ids[1]
        ? { ids: [ids[0], ids[1]], ratio: clampRatio(entry.split.ratio) }
        : null
    layouts.push({
      id: entry.id,
      pages,
      ...(tabGroups.length ? { tabGroups } : {}),
      active: local.has(entry.active) ? entry.active : pages[0].id,
      split,
    })
  }
  return layouts
}

// Serialize OS writes. Disabling restore invalidates pending protection calls before deleting the file.
export class SessionStore {
  private file: string
  private protector: Protector | null
  private report: (message: string) => void
  private revision = 0
  private timer?: NodeJS.Timeout
  private last = ''
  private writes: Promise<void> = Promise.resolve()
  constructor(dir: string, protector: Protector | null, report: (message: string) => void) {
    this.file = join(dir, 'tabs.session')
    this.protector = protector
    this.report = report
  }
  async load(catalog: Catalog) {
    if (!catalog.restore || !existsSync(this.file)) return []
    if (!this.protector) throw new Error('Windows protection is unavailable')
    return parseLayouts(await this.protector.unprotect(readFileSync(this.file)), catalog)
  }
  schedule(collect: () => SessionLayout[]) {
    if (this.timer || !this.protector) return
    this.timer = setTimeout(() => {
      void this.flush(collect())
    }, 650)
    this.timer.unref()
  }
  flush(layouts: SessionLayout[]) {
    clearTimeout(this.timer)
    this.timer = undefined
    const version = this.revision
    const data = JSON.stringify({ version: 1, layouts: layouts.filter((group) => group.id !== 'private') })
    this.writes = this.writes
      .then(async () => {
        if (version !== this.revision || data === this.last || !this.protector) return
        const encrypted = await this.protector.protect(data)
        if (version !== this.revision) return
        writeAtomic(this.file, encrypted)
        this.last = data
        this.report('')
      })
      .catch(() => {
        if (version === this.revision)
          this.report('Could not save open tabs. Your last saved session is unchanged.')
      })
    return this.writes
  }
  forget() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.revision++
    this.last = ''
    try {
      rmSync(this.file, { force: true })
      this.report('')
    } catch {
      this.report('Could not remove the saved tab session from disk.')
    }
  }
}
