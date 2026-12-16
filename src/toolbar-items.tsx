import {
  Archive,
  Files,
  ArrowDownToLine,
  Bookmark,
  BookOpen,
  LibraryBig,
  Columns2,
  History,
  Route,
  KeyRound,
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
import type { State, Tab, Command } from './shared.ts'
import type { ToolbarItem } from './toolbar-model.ts'

export const items = {
  spaces: ['Spaces', Orbit, 'Ctrl Shift E'],
  saved: ['Saved sessions', Archive, 'Ctrl Shift O'],
  tabs: ['Tab canvas', Layers, 'Ctrl Space'],
  across: ['Find across tabs', Files, 'Ctrl Shift F'],
  groups: ['Tab groups', Folders, 'Ctrl Shift G'],
  media: ['Media controls', AudioLines, 'Ctrl Shift I'],
  memory: ['Memory saver', MemoryStick, 'Ctrl Shift U'],
  cleanup: ['Tab cleanup', BrushCleaning, 'Ctrl Alt W'],
  split: ['Split view', Columns2, 'Ctrl Shift S'],
  capture: ['Page capture', ScanLine, 'Ctrl Shift X'],
  print: ['Print', Printer, 'Ctrl P'],
  reader: ['Reader mode', BookOpen, 'F9'],
  readingList: ['Reading list', LibraryBig, 'Ctrl Shift L'],
  bookmarks: ['Bookmarks', Bookmark, 'Ctrl B'],
  history: ['History', History, 'Ctrl H'],
  trail: ['Tab history', Route, 'Ctrl Alt H'],
  downloads: ['Downloads', ArrowDownToLine, 'Ctrl J'],
  sites: ['Site controls', SlidersHorizontal, 'Ctrl Shift Y'],
  blocker: ['Ad blocker', ShieldCheck, ''],
  vault: ['Passwords', KeyRound, 'Ctrl Shift P'],
  wallpaper: ['New tab background', ImagePlus, ''],
  engines: ['Search engines', Search, ''],
  themes: ['Customize', Palette, 'Ctrl ,'],
  toolbar: ['Customize toolbar', PanelTopDashed, 'Ctrl Alt T'],
} as const

const { blocker, reader, sites, toolbar, ...optional } = items

export const toolbarItems: Record<ToolbarItem, readonly [string, LucideIcon, string]> = {
  ...optional,
  commands: ['Command palette', SquareTerminal, 'Ctrl K'],
  find: ['Find in page', SearchCode, 'Ctrl F'],
  copyLink: ['Copy clean link', Link2, 'Ctrl Shift C'],
  fullscreen: ['Full screen', Maximize, 'F11'],
  mute: ['Mute tab', Volume2, 'Ctrl Shift M'],
  reopen: ['Reopen closed tab', RotateCcw, 'Ctrl Shift T'],
  duplicate: ['Duplicate tab', Copy, ''],
  verticalTabs: ['Vertical tabs', PanelLeftOpen, 'Ctrl Alt V'],
  privateOptions: ['Private browsing options', VenetianMask, ''],
}

function action(id: ToolbarItem, tab: Tab): Command {
  switch (id) {
    case 'mute':
    case 'duplicate':
      return { type: id, id: tab.id }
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
  let [title, Icon, shortcut] = toolbarItems[id]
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
  const disabled = ['find', 'copyLink', 'capture', 'print'].includes(id) && (!tab.url || !!tab.error)
  const label = title + (shortcut ? ' (' + shortcut.split(' ').join(' + ') + ')' : '')
  return { title, Icon, shortcut, label, description, className, pressed, disabled, command }
}
