import {
  Archive,
  ArrowLeftRight,
  GalleryHorizontalEnd,
  Files,
  ArrowDownToLine,
  Bookmark,
  BookOpen,
  LibraryBig,
  Columns2,
  History,
  Route,
  KeyRound,
  Keyboard,
  Layers,
  Folders,
  BrushCleaning,
  Maximize,
  MemoryStick,
  AudioLines,
  Orbit,
  Palette,
  ImagePlus,
  Printer,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  VenetianMask,
  SquareTerminal,
  SearchCode,
  Link2,
  Volume2,
  RotateCcw,
  Copy,
  PanelLeftOpen,
  PanelTopOpen,
  VolumeX,
  PanelTopDashed,
  type LucideIcon,
} from 'lucide-react'
import { binding, hotkeyNames, keyLabel, type HotkeyId, type Hotkeys } from './hotkey-model.ts'
import type { State, Tab, Command } from './shared.ts'
import type { ToolbarItem } from './toolbar-model.ts'

// Only fixed shortcuts live here. Configurable ones follow the current Space's preferences.
export type ToolEntry = readonly [title: string, icon: LucideIcon, fixed?: string]

export const items = {
  spaces: [hotkeyNames.spaces, Orbit],
  saved: [hotkeyNames.saved, Archive],
  tabs: [hotkeyNames.tabs, Layers],
  switcher: [hotkeyNames.switcher, GalleryHorizontalEnd],
  across: [hotkeyNames.across, Files],
  groups: [hotkeyNames.groups, Folders],
  media: [hotkeyNames.media, AudioLines],
  memory: [hotkeyNames.memory, MemoryStick],
  cleanup: [hotkeyNames.cleanup, BrushCleaning],
  split: [hotkeyNames.split, Columns2],
  capture: [hotkeyNames.capture, ScanLine],
  print: [hotkeyNames.print, Printer],
  reader: [hotkeyNames.reader, BookOpen],
  readingList: [hotkeyNames.readingList, LibraryBig],
  bookmarks: [hotkeyNames.bookmarks, Bookmark],
  history: [hotkeyNames.history, History],
  trail: [hotkeyNames.trail, Route],
  downloads: [hotkeyNames.downloads, ArrowDownToLine],
  sites: [hotkeyNames.sites, SlidersHorizontal],
  blocker: [hotkeyNames.blocker, ShieldCheck],
  vault: [hotkeyNames.vault, KeyRound],
  wallpaper: [hotkeyNames.wallpaper, ImagePlus],
  engines: [hotkeyNames.engines, Search],
  themes: [hotkeyNames.themes, Palette],
  toolbar: [hotkeyNames.toolbar, PanelTopDashed],
  hotkeys: ['Keyboard shortcuts', Keyboard, 'Ctrl Alt K'],
} as const

const { blocker, reader, sites, toolbar, hotkeys, ...optional } = items

export const toolbarItems: Record<ToolbarItem, ToolEntry> = {
  ...optional,
  commands: ['Command palette', SquareTerminal, 'Ctrl K'],
  find: ['Find in page', SearchCode, 'Ctrl F'],
  copyLink: ['Copy clean link', Link2, 'Ctrl Shift C'],
  fullscreen: ['Full screen', Maximize, 'F11'],
  mute: ['Mute tab', Volume2, 'Ctrl Shift M'],
  reopen: ['Reopen closed tab', RotateCcw, 'Ctrl Shift T'],
  duplicate: [hotkeyNames.duplicate, Copy],
  previousTab: [hotkeyNames.previousTab, ArrowLeftRight],
  verticalTabs: [hotkeyNames.verticalTabs, PanelLeftOpen],
  privateOptions: ['Private browsing options', VenetianMask, ''],
}

export function toolbarShortcut(map: Hotkeys, id: ToolbarItem) {
  return toolbarItems[id][2] ?? binding(map, id)
}

export function toolTitle(map: Hotkeys, id: HotkeyId, title = hotkeyNames[id]) {
  const keys = keyLabel(map, id)
  return keys ? title + ' (' + keys + ')' : title
}

export function ariaShortcut(map: Hotkeys, id: HotkeyId) {
  return (
    binding(map, id)
      .replace(/^Ctrl /, 'Control ')
      .replaceAll(' ', '+') || undefined
  )
}

// Match a complete shortcut as one string, so the final letter can't match a word in the title.
export function shortcutQuery(query: string) {
  const keys = query
    .trim()
    .toLowerCase()
    .replace(/^control\b/, 'ctrl')
    .replace(/[+\s]+/g, ' ')
  return /^(ctrl (?:shift |alt )?(?:[a-z,]|space)|f\d{1,2})$/.test(keys) ? keys : undefined
}

function action(id: ToolbarItem, tab: Tab): Command {
  switch (id) {
    case 'mute':
    case 'duplicate':
      return { type: id, id: tab.id }
    case 'previousTab':
    case 'fullscreen':
    case 'copyLink':
    case 'reopen':
    case 'verticalTabs':
      return { type: id }
    case 'split':
      return { type: 'toggleSplit' }
    case 'privateOptions':
      return { type: 'panel', panel: 'spaces' }
    default:
      return { type: 'panel', panel: id }
  }
}

export function toolInfo(id: ToolbarItem, state: State, tab: Tab) {
  let [title, Icon] = toolbarItems[id]
  const shortcut = toolbarShortcut(state.prefs.hotkeys, id)
  const command = action(id, tab)
  const pressed = command.type === 'panel' ? state.panel === command.panel : undefined
  let description: string | undefined
  let className = ''
  if (id === 'split' && state.split?.ids.includes(tab.id)) {
    title = 'Exit split view'
    className = 'split-active'
  }
  if (id === 'mute' && tab.muted) {
    title = 'Unmute tab'
    Icon = VolumeX
  }
  if (id === 'verticalTabs') {
    title = state.prefs.tabLayout.vertical ? 'Use horizontal tabs' : 'Use vertical tabs'
    Icon = state.prefs.tabLayout.vertical ? PanelTopOpen : PanelLeftOpen
  }
  if (id === 'media') {
    if (state.mediaPlaying) description = 'Media playing'
    className = 'media-trigger' + (state.mediaPlaying ? ' playing' : '')
  }
  if (id === 'downloads') {
    if (state.downloadCount) description = state.downloadCount + ' active'
    className = 'download-button' + (state.downloadCount || pressed ? ' active' : '')
  }
  const disabled =
    (id === 'previousTab' && !state.previousTab) ||
    (['find', 'copyLink', 'capture', 'print'].includes(id) && (!tab.url || !!tab.error))
  const label = title + (shortcut ? ' (' + shortcut.split(' ').join(' + ') + ')' : '')
  return { title, Icon, shortcut, label, description, className, pressed, disabled, command }
}
