import { readSwitchMode } from './switcher-model.ts'
import { readHidden } from './hide-model.ts'
import { readHotkeys } from './hotkey-model.ts'
import { readToolbar } from './toolbar-model.ts'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { readSiteRules, readDefaultZoom, validSiteHost } from './site-model.ts'
import { loadBookmarks } from './bookmark-model.ts'
import { readTabLayout } from './workspace.ts'
import { readerSettings } from './reading.ts'
import { engineFor, readEngines } from './search-engines.ts'
import { defaults, themes, webURL, type Preferences, type Link } from './shared.ts'

export function writeAtomic(file: string, data: string | Buffer) {
  const temp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, data, { mode: 0o600, flag: 'wx', flush: true })
  try {
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

export function isLink(link: Link) {
  return (
    typeof link?.title === 'string' &&
    link.title.trim().length > 0 &&
    link.title.length <= 256 &&
    typeof link.url === 'string' &&
    !!webURL(link.url)
  )
}

export function loadPrefs(file: string): Preferences {
  const prefs = structuredClone(defaults)
  if (!existsSync(file)) return prefs
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (data.bookmarkBar === 'home' || data.bookmarkBar === 'always') prefs.bookmarkBar = data.bookmarkBar
    prefs.toolbar = readToolbar(data.toolbar)
    prefs.hotkeys = readHotkeys(data.hotkeys)
    prefs.hiddenElements = readHidden(data.hiddenElements)
    prefs.switchMode = readSwitchMode(data.switchMode)
    prefs.tabLayout = readTabLayout(data.tabLayout)
    prefs.reader = readerSettings(data.reader) ?? prefs.reader
    if (themes.includes(data.theme)) prefs.theme = data.theme
    prefs.customEngines = readEngines(data.customEngines)
    prefs.engine = engineFor(data.engine, prefs.customEngines)?.id ?? defaults.engine
    prefs.siteRules = readSiteRules(data.siteRules)
    prefs.defaultZoom = readDefaultZoom(data.defaultZoom)
    if (Array.isArray(data.allowedSites))
      prefs.allowedSites = Array.from(new Set<string>(data.allowedSites.filter(validSiteHost)))
    for (const key of [
      'autoUpdate',
      'webIcons',
      'adBlock',
      'glow',
      'clock',
      'links',
      'favoriteShortcuts',
    ] as const)
      if (typeof data[key] === 'boolean') prefs[key] = data[key]
    if (Array.isArray(data.shortcuts)) prefs.shortcuts = data.shortcuts.filter(isLink).slice(0, 7)
    Object.assign(prefs, loadBookmarks(data))
  } catch {
    /* Start with usable defaults for a damaged preferences file. */
  }
  return prefs
}
