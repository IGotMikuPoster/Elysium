import type { RecoveryAction } from './recovery-model.ts'
import type { SwitcherState, SwitchMode, SwitchAction } from './switcher-model.ts'
import type { SiteBadge } from './badge-model.ts'
import type { HiddenRule, HiddenAction, HiddenResult, PickerState, PickerAction } from './hide-model.ts'
import type { Hotkeys } from './hotkey-model.ts'
import type { CleanupState, CleanupRequest, CleanupResult } from './cleanup-model.ts'
import type { PeekAction, PeekState } from './peek-model.ts'
import type { TrailDirection, TrailRequest, TrailSnapshot } from './trail-model.ts'
import { defaultToolbar, type ToolbarItem } from './toolbar-model.ts'
import {
  builtins,
  engineFor,
  searchURL,
  type Engine,
  type EngineDraft,
  type SearchEngine,
} from './search-engines.ts'
import type { MediaRequest, MediaResult } from './media-model.ts'
import type { SitePreferences, SiteRequest, SiteResult } from './site-model.ts'
import type { CaptureRequest, CaptureResult } from './capture-model.ts'
import type { PrintSettings } from './print-model.ts'

export type { Engine, EngineDraft, SearchEngine }
export type PrintRequest =
  { type: 'preview'; settings: PrintSettings } | { type: 'save' | 'print'; token: string }
export type PrintResult = {
  error?: string
  token?: string
  bytes?: Uint8Array
  saved?: boolean
  cancelled?: boolean
  printed?: boolean
}

export type EngineRequest =
  { type: 'save'; draft: EngineDraft; id?: Engine } | { type: 'default' | 'remove'; id: Engine }
export type EngineResult = { error?: string; id?: Engine }
export const themes = [
  'Amethyst',
  'Graphite',
  'Ocean',
  'Forest',
  'Rose',
  'Pearl',
  'Ember',
  'Midnight',
  'Lagoon',
  'Mint',
  'Sand',
  'Blossom',
] as const
export type PresetTheme = (typeof themes)[number]
export type Theme = PresetTheme | `custom-${string}`
export type Palette = { base: string; accent: string; glow: string }
export type WallpaperSettings = {
  x: number
  y: number
  zoom: number
  tint: number
  blur: number
  fit: 'cover' | 'contain'
  align: 'left' | 'center' | 'right'
}
export const defaultWallpaperSettings: WallpaperSettings = {
  x: 50,
  y: 50,
  zoom: 100,
  tint: 35,
  blur: 0,
  fit: 'cover',
  align: 'center',
}
export type Wallpaper = {
  token: string
  width: number
  height: number
  settings: WallpaperSettings
  palette: Palette
}
export type WallpaperRequest =
  { type: 'choose' } | { type: 'save'; token: string; settings: WallpaperSettings } | { type: 'remove' }
export type WallpaperResult = { image?: Wallpaper; error?: string; cancelled?: boolean; saved?: boolean }
export type ThemeDraft = Palette & { name: string }
export type CustomTheme = ThemeDraft & { id: `custom-${string}` }
export type ThemeRequest =
  | { type: 'apply'; theme: Theme }
  | { type: 'save'; draft: ThemeDraft; id?: CustomTheme['id'] }
  | { type: 'remove'; id: CustomTheme['id'] }
export type ThemeResult = { error?: string }
export const spaceIcons = ['Orbit', 'Work', 'Study', 'Games', 'Music', 'Code', 'Travel', 'Ideas'] as const
export type SpaceIcon = (typeof spaceIcons)[number]
export type SleepMinutes = 0 | 15 | 30 | 60 | 120
export type MemoryStatus =
  | 'ready'
  | 'sleeping'
  | 'current'
  | 'split'
  | 'pinned'
  | 'site'
  | 'kept'
  | 'playing'
  | 'download'
  | 'edited'
  | 'loading'
  | 'new'
  | 'unavailable'
  | 'closing'
export type MemoryRow = { id: number; status: MemoryStatus; idleMinutes: number; keepAwake: boolean }
export type SleepTarget = { id: number; revision: number }
export type MemoryRequest =
  | { type: 'sleep'; targets: SleepTarget[] }
  | { type: 'keep'; id: number; value: boolean }
  | { type: 'timer'; minutes: SleepMinutes }
export type MemoryResult = { error?: string; message?: string }
export type SpaceMeta = {
  id: string
  name: string
  icon: SpaceIcon
  theme: Theme
  sleepMinutes?: SleepMinutes
}
export type SpaceSummary = SpaceMeta & { count: number; playing: boolean }
export type Link = { title: string; url: string }
export type Visit = Link & { id: string; time: number; count: number }
export type ClosedTab = Visit & { pinned: boolean; muted: boolean; groupName?: string }
export type HistoryDays = 0 | 7 | 30 | 90
export type HistoryRequest =
  | { type: 'setDays'; days: HistoryDays }
  | { type: 'remove'; ids: string[] }
  | { type: 'undo' | 'clear' | 'discard' }
export type HistoryResult = { error?: string; message?: string }
export type BookmarkBarMode = 'off' | 'home' | 'always'
export type BookmarkBarView = 'all' | 'favorites'
export type BookmarkBarRequest =
  | { type: 'mode'; mode: BookmarkBarMode }
  | { type: 'open'; url: string; target: 'current' | 'new' | 'background' | 'split' }
  | { type: 'favorite'; url: string; value: boolean }
  | { type: 'reorder'; url: string; to: string }
  | { type: 'context'; url?: string }
export type Bookmark = Link & { folder?: string[]; favorite?: boolean; note?: string }
export type BookmarkLibrary = { bookmarks: Bookmark[]; bookmarkFolders: string[][] }
export type BookmarkEdit =
  | { type: 'edit'; original?: string; bookmark: Bookmark }
  | { type: 'move'; urls: string[]; folder: string[] }
  | { type: 'favorite'; urls: string[]; value: boolean }
  | { type: 'remove'; urls: string[] }
  | { type: 'createFolder' | 'removeFolder'; path: string[] }
  | { type: 'renameFolder'; path: string[]; name: string }
export type BookmarkRequest =
  | BookmarkEdit
  | { type: 'undo' | 'importFile' | 'commitImport' | 'cancelImport' | 'exportFile' }
  | { type: 'saveTabs'; folder: string[] }
  | { type: 'openTabs'; urls: string[] }
export type ImportSummary = {
  added: number
  folders: number
  duplicates: number
  skipped: number
  sample: Bookmark[]
}
export type BookmarkResult = {
  error?: string
  message?: string
  preview?: ImportSummary
  cancelled?: boolean
}
export type Protection = {
  blocked: number
  total: number
  hosts: [string, number][]
  rules: { network: number; cosmetic: number; version: string }
}
export type ReaderSettings = {
  tone: 'Auto' | 'Paper' | 'Night'
  font: 'Serif' | 'Sans'
  width: 'Narrow' | 'Standard' | 'Wide'
  size: number
}
export const defaultReader: ReaderSettings = { tone: 'Auto', font: 'Serif', width: 'Standard', size: 20 }
export type Passage = { text: string; href?: string; style?: 'bold' | 'italic' | 'code' }
export type Block = {
  kind: 'paragraph' | 'heading' | 'subheading' | 'quote' | 'code' | 'item' | 'caption'
  parts: Passage[]
}
export type Article = Link & { author: string; blocks: Block[]; words: number }
export const highlightColors = ['Gold', 'Mint', 'Sky', 'Rose'] as const
export type HighlightColor = (typeof highlightColors)[number]
export type HighlightRange = { startBlock: number; startOffset: number; endBlock: number; endOffset: number }
export type HighlightDraft = HighlightRange & { color: HighlightColor; note: string }
export type Highlight = HighlightDraft & { id: string }
export type HighlightChange =
  | { type: 'add'; draft: HighlightDraft }
  | { type: 'edit'; id: string; color: HighlightColor; note: string }
  | { type: 'delete'; id: string }
export type HighlightHit = { id: string; bookId: string; quote: string; note: string; color: HighlightColor }
export const highlightPageSize = 20
export type HighlightPage = { rows: HighlightHit[]; total: number; offset: number; unavailable: number }
export type SavedArticle = Link & {
  id: string
  time: number
  progress: number
  words: number
  highlightCount?: number
}
export type ReadingRequest =
  | { type: 'recover'; id: string }
  | { type: 'extract' | 'list' }
  | { type: 'copyQuote'; reader: string; id: string }
  | { type: 'annotate'; reader: string; change: HighlightChange; progress: number }
  | { type: 'highlights'; query: string; color?: HighlightColor; offset: number }
  | { type: 'save'; reader: string; progress: number }
  | { type: 'open' | 'remove'; id: string }
  | { type: 'position'; reader: string; id: string; progress: number }
export type ReadingResult = {
  reader?: string
  changed?: boolean
  highlights?: Highlight[]
  selected?: string
  matches?: HighlightPage
  article?: Article
  book?: SavedArticle
  list?: SavedArticle[]
  error?: string
  unreadable?: number
}
export type TabLayout = { vertical: boolean; side: 'left' | 'right'; compact: boolean; width: number }
export const defaultTabLayout: TabLayout = { vertical: false, side: 'left', compact: false, width: 260 }
export type Preferences = BookmarkLibrary &
  SitePreferences & {
    bookmarkBar: BookmarkBarMode
    toolbar: ToolbarItem[]
    hotkeys: Hotkeys
    switchMode: SwitchMode
    tabLayout: TabLayout
    reader: ReaderSettings
    autoUpdate: boolean
    webIcons: boolean
    adBlock: boolean
    hiddenElements: HiddenRule[]
    theme: Theme
    engine: Engine
    customEngines: SearchEngine[]
    glow: boolean
    clock: boolean
    links: boolean
    favoriteShortcuts: boolean
    shortcuts: Link[]
  }
export const defaults: Preferences = {
  bookmarkBar: 'off',
  toolbar: [...defaultToolbar],
  hotkeys: {},
  switchMode: 'ordered',
  tabLayout: defaultTabLayout,
  reader: defaultReader,
  autoUpdate: true,
  webIcons: true,
  adBlock: true,
  hiddenElements: [],
  siteRules: [],
  defaultZoom: 100,
  allowedSites: [],
  theme: 'Amethyst',
  engine: 'Google',
  customEngines: [],
  glow: true,
  clock: true,
  links: true,
  favoriteShortcuts: false,
  bookmarks: [],
  bookmarkFolders: [],
  shortcuts: [
    { title: 'YouTube', url: 'https://www.youtube.com/' },
    { title: 'GitHub', url: 'https://github.com/' },
    { title: 'Discord', url: 'https://discord.com/app' },
    { title: 'Reddit', url: 'https://www.reddit.com/' },
    { title: 'Spotify', url: 'https://open.spotify.com/' },
    { title: 'Twitch', url: 'https://www.twitch.tv/' },
  ],
}

export function webURL(raw: string): URL | null {
  if (!raw || raw.length > 16384 || /[\x00-\x1f\\]/.test(raw)) return null
  try {
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

const trackingKey =
  /^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|twclid|ttclid|yclid|gbraid|wbraid|igshid|mc_cid|mc_eid)$/i

// Work with the raw query so unrelated encodings, repeated keys and fragments survive copying.
export function cleanLink(raw: string) {
  if (!webURL(raw)) return null
  const hash = raw.indexOf('#')
  const base = hash < 0 ? raw : raw.slice(0, hash)
  const fragment = hash < 0 ? '' : raw.slice(hash)
  const start = base.indexOf('?')
  if (start < 0) return { url: raw, removed: 0 }
  const keys = base.slice(start + 1).split('&')
  const kept = keys.filter((part) => {
    const key = part.split('=', 1)[0]
    try {
      return !trackingKey.test(decodeURIComponent(key))
    } catch {
      return true
    }
  })
  const removed = keys.length - kept.length
  return {
    url: removed ? base.slice(0, start) + (kept.length ? '?' + kept.join('&') : '') + fragment : raw,
    removed,
  }
}

export function siteURL(raw: string) {
  const value = raw.trim()
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(value)
  if (/^https?:\/\//i.test(value)) return webURL(value)
  const host = value.split(/[/?#]/, 1)[0].replace(/:\d+$/, '')
  if (!local && (!host.includes('.') || host.startsWith('.') || /[\s:@\\]/.test(host))) return null
  return webURL((local ? 'http://' : 'https://') + value)
}

export function navigateTo(raw: string, engine: Engine, custom: SearchEngine[] = []): string | null {
  const value = raw.trim()
  if (!value || value.length > 16384) return null
  if (value.startsWith('!')) {
    const alias = value.split(/\s+/, 1)[0].toLowerCase()
    const target = [...builtins, ...custom].find((item) => item.alias === alias)
    return target ? searchURL(target, value.slice(alias.length)) : null
  }
  const website = siteURL(value)
  if (website) return website.href
  if (/^[\w+.-]+:|^[/\\]{2}|^\S+@\S+\.[^\s]+$/.test(value)) return null
  const provider = engineFor(engine, custom)
  return provider ? searchURL(provider, value) : null
}

export function httpsOrigin(raw: string) {
  const url = webURL(raw)
  return url?.protocol === 'https:' ? url.origin : null
}

export const tabColors = ['Violet', 'Blue', 'Teal', 'Green', 'Amber', 'Coral', 'Pink', 'Slate'] as const
export type TabColor = (typeof tabColors)[number]
export type TabGroup = { id: string; name: string; color: TabColor; collapsed: boolean }
export type SiteGroup = { host: string; ids: number[] }
export const maxSavedTabs = 200
export const maxSavedSessions = 50
export type SavedPage = Link & {
  id: number
  group?: string
  parent?: number
  pinned: boolean
  muted: boolean
  position?: { x: number; y: number }
}
export type SavedSession = {
  id: string
  name: string
  time: number
  space: SpaceMeta
  pages: SavedPage[]
  tabGroups: TabGroup[]
  active: number
  split: Split | null
}
export type SavedRequest =
  | { type: 'list' | 'clear' }
  | { type: 'save'; name: string; ids: number[] }
  | { type: 'replace'; id: string; ids: number[] }
  | { type: 'rename'; id: string; name: string }
  | { type: 'delete'; id: string }
  | { type: 'restore'; id: string; ids: number[]; spaceName: string }
  | { type: 'add'; id: string; ids: number[] }
  | { type: 'open'; id: string; tab: number }
export type SavedResult = {
  error?: string
  message?: string
  id?: string
  sessions?: SavedSession[]
  unreadable?: number
  opened?: boolean
}
export type GroupChange =
  | { type: 'create'; ids: number[]; name: string; color: TabColor }
  | { type: 'edit'; id: string; name: string; color: TabColor }
  | { type: 'toggle' | 'ungroup' | 'newTab' | 'save'; id: string }
  | { type: 'move'; ids: number[]; group?: string }
  | { type: 'sites'; sites: SiteGroup[] }
  | { type: 'openFolder'; path: string[] }
  | { type: 'reorder'; from: string; to: string }
  | { type: 'undo' }
export type GroupResult = { error?: string; group?: string; message?: string }
export type GroupIntent = { tab?: number; edit?: string }
export type Split = { ids: [number, number]; ratio: number }
export type Tab = Link & {
  recovery?: { id: string; back: boolean; saved?: { title: string; time: number } }
  icon?: string
  group?: string
  position?: { x: number; y: number }
  parked: boolean
  parent?: number
  pinned: boolean
  muted: boolean
  audible: boolean
  id: number
  forward: boolean
  loading: boolean
  error?: string
  zoom: number
  temporaryZoom?: boolean
  siteAwake?: boolean
}
export type Download = {
  id: string
  file: string
  host: string
  state: 'progressing' | 'paused' | 'interrupted' | 'completed' | 'cancelled' | 'failed'
  progress: number
  received: number
  total: number
  speed: number
  started: number
  finished?: number
  resumable: boolean
  missing?: boolean
}
export type DownloadAction =
  'pause' | 'resume' | 'cancel' | 'remove' | 'show' | 'clear' | 'pauseAll' | 'resumeAll'
export type Panel =
  | 'settings'
  | 'update'
  | 'switcher'
  | 'peek'
  | 'media'
  | 'across'
  | 'capture'
  | 'print'
  | 'memory'
  | 'cleanup'
  | 'reader'
  | 'readingList'
  | 'spaces'
  | 'saved'
  | 'groups'
  | 'commands'
  | 'blocker'
  | 'picker'
  | 'hidden'
  | 'sites'
  | 'split'
  | 'engines'
  | 'themes'
  | 'wallpaper'
  | 'vault'
  | 'history'
  | 'bookmarks'
  | 'bar'
  | 'trail'
  | 'downloads'
  | 'tabs'
  | 'menu'
  | 'toolbar'
  | 'hotkeys'
  | 'overflow'
  | 'shortcut'
  | 'find'
export type VaultStatus = 'unavailable' | 'new' | 'locked' | 'open'
export type FullscreenState = { kind: 'browser' | 'page'; origin: string; bar: boolean }
export const FULLSCREEN_BAR_HEIGHT = 48

export type AcrossHit = {
  key: string
  tab: number
  count: number
  snippets: { before: string; hit: string; after: string }[]
  truncated: boolean
}
export type AcrossRequest =
  | { type: 'search'; query: string; matchCase: boolean; refresh?: boolean }
  | { type: 'open'; key: string }
  | { type: 'cancel' }
export type AcrossResult = {
  hits?: AcrossHit[]
  searched?: number
  skipped?: number
  truncated?: number
  opened?: boolean
  error?: string
}
export type FindOptions = { query: string; matchCase: boolean }
export type State = {
  browser: import('./updates.ts').BrowserStatus
  recoveryReader?: string
  switcher?: SwitcherState
  previousTab?: number
  badges: [string, SiteBadge][]
  cleanup?: CleanupState
  peek?: PeekState
  across?: FindOptions & { id: string; revision: number }
  find?: FindOptions
  mediaTab?: number
  mediaId?: string
  mediaPlaying: boolean
  trail?: TrailSnapshot
  toolbarId?: string
  hotkeyId?: string
  picker?: PickerState
  hiddenId?: string
  hiddenUndo: boolean
  enginesId?: string
  savedId?: string
  wallpaper?: Wallpaper
  wallpaperId?: string
  wallpaperUnavailable?: boolean
  wallpaperLoading?: boolean
  captureId?: string
  printId?: string
  fullscreen: FullscreenState | null
  memory: (MemoryRow & SleepTarget)[]
  starred: boolean
  barView: BookmarkBarView
  bar?: { favorites: Link[]; count: number; favorite: boolean }
  favoriteLinks: Link[]
  bookmarkUndo: boolean
  reuseBookmarks?: boolean
  spaces: SpaceSummary[]
  space: string
  restoreTabs: boolean
  restoreAvailable: boolean
  restoreError: string
  otherTabs: (Link & { id: number; spaceName: string; groupName?: string })[]
  protection: Protection
  split: Split | null
  tabGroups: TabGroup[]
  groupUndo: boolean
  groupIntent?: GroupIntent
  memoryIntent?: number
  tabs: Tab[]
  active: number
  siteId?: string
  panel: Panel | null
  maximized: boolean
  prefs: Preferences
  customThemes: CustomTheme[]
  history: Visit[]
  recentlyClosed: ClosedTab[]
  historyDays: HistoryDays
  historyAvailable: boolean
  historyProblem: string
  historyPaused: boolean
  historyUndo: boolean
  reuseHistory?: boolean
  downloads: Download[]
  downloadCount: number
  vault: VaultStatus
  matches: string
}
export type SearchData = Pick<State, 'otherTabs'> & { history: Link[]; bookmarks?: Bookmark[] }
export type Command =
  | { type: 'browser'; action: 'default' | 'check' | 'install' | 'enable' | 'disable' | 'release' }
  | { type: 'recover'; tab: number; id: string; action: RecoveryAction }
  | { type: 'switchTab'; id: string; action: SwitchAction }
  | { type: 'previousTab' }
  | { type: 'fullscreen' | 'exitFullscreen' | 'fullscreenControls' }
  | { type: 'fullscreenHover'; inside: boolean }
  | { type: 'closedTab'; space: string; action: 'restore' | 'forget'; id: string }
  | { type: 'showTrail'; direction: TrailDirection; tab: number }
  | { type: 'showBookmarks'; view: BookmarkBarView }
  | { type: 'tabLayout'; space: string; value: TabLayout }
  | { type: 'railWidth'; space: string; width: number | null; commit?: boolean }
  | { type: 'manageGroup'; id: string }
  | { type: 'readerSettings'; value: ReaderSettings }
  | { type: 'suggest'; id: number; height: number }
  | { type: 'navigate'; value: string; target?: 'new' | 'split' }
  | {
      type:
        | 'new'
        | 'reopen'
        | 'back'
        | 'forward'
        | 'reload'
        | 'home'
        | 'bookmark'
        | 'toggleBookmarkBar'
        | 'focusBar'
        | 'favoritePage'
        | 'copyLink'
        | 'addressMenu'
        | 'minimize'
        | 'maximize'
        | 'quit'
        | 'clearData'
        | 'swap'
        | 'unsplit'
        | 'nextPane'
        | 'toggleSplit'
        | 'private'
        | 'endPrivate'
        | 'verticalTabs'
        | 'compactTabs'
        | 'filterTabs'
        | 'resetPositions'
    }
  | { type: 'editSpace'; id?: string; name: string; icon: SpaceIcon; theme: Theme }
  | { type: 'chooseSpace' | 'removeSpace'; space: string }
  | { type: 'jumpTab'; id: number }
  | { type: 'transfer'; id: number; space: string }
  | { type: 'position'; id: number; x: number; y: number }
  | { type: 'restoreTabs'; enabled: boolean }
  | { type: 'select' | 'close' | 'zoom' | 'branch' | 'pin' | 'mute' | 'duplicate' | 'tabMenu'; id: number }
  | { type: 'split'; id?: number; value?: string }
  | { type: 'ratio'; value: number }
  | { type: 'stepRatio'; step: -1 | 1 }
  | { type: 'reorder'; from: number; to: number }
  | { type: 'focusPage'; id?: number }
  | { type: 'pane'; id: number; value?: string }
  | { type: 'download'; action: DownloadAction; id?: string }
  | { type: 'panel'; panel: Panel | null; resumeSearch?: number }
  | { type: 'siteRule'; host: string; allow: boolean }
  | {
      type: 'pref'
      key: keyof Omit<
        Preferences,
        | 'theme'
        | 'bookmarks'
        | 'bookmarkFolders'
        | 'shortcuts'
        | keyof SitePreferences
        | 'reader'
        | 'toolbar'
        | 'hotkeys'
        | 'hiddenElements'
        | 'bookmarkBar'
        | 'tabLayout'
      >
      value: string | boolean
    }
  | { type: 'shortcut'; index: number; link?: Link }
  | { type: 'find'; value: string; next?: boolean; matchCase?: boolean }
export type Login = { id: string; origin: string; username: string }
export type VaultCommand =
  | { type: 'create' | 'unlock'; passphrase: string }
  | { type: 'list' | 'lock' }
  | { type: 'save'; id?: string; origin: string; username: string; password: string }
  | { type: 'delete' | 'reveal' | 'fill'; id: string }
export type VaultResult = { error?: string; entries?: Login[]; password?: string; filled?: boolean }
export type Signal =
  | { type: 'linkTarget'; tab: number; url: string }
  | { type: 'peekAddress' | 'peekControls' }
  | { type: 'location'; tab: number }
  | { type: 'focusFind' | 'focusBar' }
  | { type: 'filterTabs' }
  | { type: 'message'; text: string }
export interface Bridge {
  cleanup(id: string, request: CleanupRequest): Promise<CleanupResult>
  peek(id: string, action: PeekAction): Promise<void>
  media(id: string, request: MediaRequest): Promise<MediaResult>
  across(id: string, request: AcrossRequest): Promise<AcrossResult>
  saved(id: string, request: SavedRequest): Promise<SavedResult>
  sites(id: string, request: SiteRequest): Promise<SiteResult>
  state(): Promise<State>
  capture(id: string, request: CaptureRequest): Promise<CaptureResult>
  print(id: string, request: PrintRequest): Promise<PrintResult>
  memory(space: string, request: MemoryRequest): Promise<MemoryResult>
  memoryUsage(): Promise<number | null>
  wallpaper(id: string, request: WallpaperRequest): Promise<WallpaperResult>
  trail(id: string, request: TrailRequest): Promise<{ error?: string }>
  hidden(id: string, action: HiddenAction): Promise<HiddenResult>
  pick(id: string, action: PickerAction): Promise<HiddenResult>
  hotkeys(id: string, value: Hotkeys): Promise<{ error?: string }>
  toolbar(id: string, value: ToolbarItem[] | ToolbarItem): Promise<{ error?: string }>
  engines(id: string, request: EngineRequest): Promise<EngineResult>
  themes(space: string, request: ThemeRequest): Promise<ThemeResult>
  history(space: string, request: HistoryRequest): Promise<HistoryResult>
  tabGroups(space: string, request: GroupChange): Promise<GroupResult>
  bookmarkBar(space: string, tab: number, request: BookmarkBarRequest): Promise<BookmarkResult>
  bookmarks(request: BookmarkRequest): Promise<BookmarkResult>
  reading(request: ReadingRequest): Promise<ReadingResult>
  searchData(id: number, panel: Panel | null): Promise<SearchData>
  send(command: Command): void
  vault(command: VaultCommand): Promise<VaultResult>
  onState(listener: (state: State) => void): () => void
  onSignal(listener: (event: Signal) => void): () => void
}
declare global {
  interface Window {
    elysium: Bridge
  }
}
