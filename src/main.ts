import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  type Input,
} from 'electron'
import { join } from 'node:path'
import { version } from '../package.json'
import {
  BrowserUpdates,
  windowsDefaults,
  installedBrowser,
  externalLink,
  cleanSetups,
} from './browser-settings.ts'
import { releases } from './updates.ts'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { SiteSettings } from './site-settings.ts'
import { changeSite, siteHost, type SiteRequest, type SiteResult } from './site-model.ts'
import type { CaptureRequest, CaptureResult } from './capture-model.ts'
import { CaptureSession } from './capturing.ts'
import { PrintSession } from './printing.ts'
import { Fullscreen } from './fullscreen.ts'
import { LinkPreview } from './link-preview.ts'
import { isPeekAction, peekShortcut, type PeekAction } from './peek-model.ts'
import { PageRecovery, type RecoveryCopy } from './page-recovery.ts'
import { TabSwitcher } from './tab-switcher.ts'
import { readSwitchMode } from './switcher-model.ts'
import { TabCleanup, type CleanupIntent } from './tab-cleanup.ts'
import type { CleanupResult } from './cleanup-model.ts'
import { createTrail } from './tab-trail.ts'
import type { TrailDirection } from './trail-model.ts'
import { BrowsingHistory } from './history.ts'
import { isTheme, paletteFor, themeColors } from './theme-model.ts'
import { changeThemes } from './theme-library.ts'
import { recentLinks } from './history-model.ts'
import { DownloadManager } from './download-manager.ts'
import { bookmarkBarMenu } from './bookmark-bar-menu.ts'
import { BookmarkManager } from './bookmark-manager.ts'
import { Tabs } from './tabs.ts'
import { readTabLayout, showsBookmarks } from './workspace.ts'
import { ElementPicker } from './element-picker.ts'
import { addHidden, editHidden, type HiddenRule, type HiddenResult } from './hide-model.ts'
import { AdBlocker } from './blocker.ts'
import { readCatalog, SessionStore, spaceName, validPosition, type SessionLayout } from './sessions.ts'
import { MediaControls } from './media-controls.ts'
import type { MediaRequest, MediaResult } from './media-model.ts'
import { AcrossSearch } from './across-search.ts'
import { WallpaperStore, type WallpaperAction } from './wallpaper-store.ts'
import { SavedStore } from './saved-store.ts'
import { SavedLibrary } from './saved-actions.ts'
import { Shelf, sameArticle } from './shelf.ts'
import { highlightQuote } from './highlights.ts'
import { readerSettings } from './reading.ts'
import { Vault, type Protector } from './vault.ts'
import { isLink, loadPrefs, writeAtomic } from './store.ts'
import { changeEngines } from './engine-library.ts'
import { readHotkeys, validHotkeys } from './hotkey-model.ts'
import { matchTool, targetsSource, toolCommand } from './hotkey-actions.ts'
import { maxToolbar, privateToolbar, toolbarAllowed, validToolbar } from './toolbar-model.ts'
import { engineFor } from './search-engines.ts'
import {
  type EngineRequest,
  type EngineResult,
  cleanLink,
  siteURL,
  navigateTo,
  type CustomTheme,
  type ThemeRequest,
  type ThemeResult,
  spaceIcons,
  type SpaceMeta,
  type BookmarkBarRequest,
  type BookmarkBarView,
  type BookmarkBarMode,
  type BookmarkRequest,
  type BookmarkResult,
  type ReadingRequest,
  type ReadingResult,
  type Article,
  type Preferences,
  webURL,
  type Command,
  type State,
  type Signal,
  type Panel,
  type AcrossRequest,
  type AcrossResult,
  type FindOptions,
  type SavedRequest,
  type SavedResult,
  type PrintRequest,
  type PrintResult,
  type MemoryRequest,
  type MemoryResult,
  type GroupChange,
  type GroupIntent,
  type GroupResult,
  type HistoryRequest,
  type HistoryResult,
  type VaultCommand,
} from './shared.ts'
import { isSleepMinutes } from './memory-model.ts'

app.setName('Elysium')
app.enableSandbox()
app.setAppUserModelId('io.github.igotmikuposter.elysium')
protocol.registerSchemesAsPrivileged([{ scheme: 'elysium', privileges: { standard: true, secure: true } }])
const shellURL = 'elysium://shell/index.html'
const files = new Map([
  ['/index.html', 'text/html'],
  ['/print-frame.html', 'text/html'],
  ['/print-frame.js', 'text/javascript'],
  ['/ui.js', 'text/javascript'],
  ['/ui.css', 'text/css'],
  ['/manrope.woff2', 'font/woff2'],
  ['/mark.svg', 'image/svg+xml'],
])
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; frame-src elysium://shell/print-frame.html; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"
const previewCsp =
  "default-src 'none'; script-src elysium://shell/print-frame.js; base-uri 'none'; frame-ancestors elysium://shell; sandbox allow-scripts"
const panels: Panel[] = [
  'settings',
  'switcher',
  'print',
  'capture',
  'reader',
  'readingList',
  'menu',
  'toolbar',
  'hotkeys',
  'overflow',
  'spaces',
  'saved',
  'across',
  'media',
  'groups',
  'commands',
  'blocker',
  'picker',
  'hidden',
  'sites',
  'split',
  'bookmarks',
  'history',
  'trail',
  'engines',
  'themes',
  'wallpaper',
  'vault',
  'shortcut',
  'downloads',
  'memory',
  'cleanup',
  'tabs',
  'find',
]

const pendingLinks: string[] = []
let onExternalLink: ((url: string) => void) | undefined

async function start() {
  Menu.setApplicationMenu(null)
  let ready = false
  const local = session.fromPartition('shell')
  const web = session.fromPartition('persist:sites')
  function restrict(partition: Electron.Session) {
    partition.setPermissionRequestHandler((contents, permission, callback, frame) =>
      callback(ready && partition !== local && fullscreen.request(contents, permission, frame)),
    )
    partition.setPermissionCheckHandler(
      (contents, permission, _origin, frame) =>
        ready && partition !== local && fullscreen.canRequest(contents, permission, frame),
    )
    partition.setDevicePermissionHandler(() => false)
  }
  restrict(local)
  restrict(web)
  local.protocol.handle('elysium', async (request) => {
    const url = new URL(request.url)
    if (
      ready &&
      url.host === 'shell' &&
      !url.search &&
      request.method === 'GET' &&
      (url.pathname.startsWith('/wallpaper/') || url.pathname.startsWith('/site-icon/'))
    ) {
      const icon = url.pathname.startsWith('/site-icon/')
      const bytes = icon
        ? current().sites.icons.bytes(url.pathname.slice('/site-icon/'.length))
        : wallpapers.bytes(tabs.space.id, url.pathname.slice('/wallpaper/'.length))
      return new Response(bytes ? new Uint8Array(bytes) : null, {
        status: bytes ? 200 : 404,
        headers: {
          'Content-Type': icon ? 'image/png' : 'image/webp',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }
    const type = files.get(url.pathname)
    if (url.host !== 'shell' || !type) return new Response(null, { status: 404 })
    return new Response(await readFile(join(__dirname, url.pathname.slice(1))), {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': url.pathname === '/print-frame.html' ? previewCsp : csp,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })

  const dir = app.getPath('userData')
  const prefsPath = join(dir, 'preferences.json')
  const normalPrefs = loadPrefs(prefsPath)
  const catalog = readCatalog(dir, normalPrefs.theme)
  const available =
    process.platform === 'win32' && (await safeStorage.isAsyncEncryptionAvailable().catch(() => false))
  const protector: Protector | null = available
    ? {
        protect: (value) => safeStorage.encryptStringAsync(value),
        unprotect: async (data) => (await safeStorage.decryptStringAsync(data)).result,
      }
    : null
  const wallpapers = new WallpaperStore(dir, protector)
  await wallpapers.select(catalog.current)
  const history = new BrowsingHistory(dir, protector, (text) => {
    if (ready && !tabs.privateMode) message(text)
  })
  await history.load(catalog.spaces)
  const savedStore = protector ? new SavedStore(dir, protector) : null
  let picker: ElementPicker | undefined
  let hiddenPanel: { id: string; space: string } | undefined
  let hotkeyPanel: { id: string; space: string } | undefined
  let toolbarPanel: { id: string; space: string } | undefined
  let enginePanel: { id: string; space: string; resumeSearch?: number } | undefined
  let savedLibrary: SavedLibrary | undefined
  let media: MediaControls | undefined
  let across: AcrossSearch | undefined
  const shelf = protector
    ? new Shelf(dir, protector, () => message('Could not save reading progress.'))
    : null
  const recovery = new PageRecovery(shelf, () => {
    if (ready && !closing) sendState()
  })
  let readingSource: { id: number; url: string; space: string; copy?: RecoveryCopy } | undefined
  let readingGeneration = 0
  let reader: { token: string; article: Article; bookId?: string; changed?: boolean } | undefined
  let highlightSearch = 0
  const vault = new Vault(join(dir, 'logins.vault'), protector, update)
  let restoreError = ''
  let restorePaused = false
  const sessions = new SessionStore(dir, protector, (error) => {
    if (restoreError === error) return
    restoreError = error
    update()
  })
  let restored: SessionLayout[] = []
  try {
    restored = await sessions.load(catalog)
  } catch {
    restorePaused = true
    restoreError =
      'Restore paused. Your saved tabs could not be opened. Restart to retry, or turn off restore to delete that session.'
  }
  let panel: Panel | null = null
  let peek: LinkPreview | undefined
  let trail: ReturnType<typeof createTrail> | undefined
  let barView: BookmarkBarView = 'all'
  let siteSource:
    { id: string; space: string; tab: number; revision: number; host?: string; url: string } | undefined
  let capture: CaptureSession | undefined
  let printing: PrintSession | undefined
  let groupIntent: GroupIntent | undefined
  let memoryIntent: number | undefined
  let cleanup: TabCleanup | undefined
  let previewWidth: { space: string; width: number } | undefined
  let suggestions: { id: number; height: number } | undefined
  let closing = false
  let confirmingQuit = false
  let quitConfirmed = false
  const initialTheme = catalog.spaces.find((item) => item.id === catalog.current)!.theme
  const win = new BrowserWindow({
    title: 'Elysium',
    width: 1376,
    height: 886,
    minWidth: 800,
    minHeight: 540,
    show: false,
    frame: false,
    backgroundColor: themeColors(paletteFor(initialTheme, catalog.customThemes)).base,
    icon: join(__dirname, 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      session: local,
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  })
  const chrome = win.webContents
  type Environment = {
    manager: BookmarkManager
    web: Electron.Session
    prefs: Preferences
    blocker: AdBlocker
    hiddenUndo?: HiddenRule[]
    sites: SiteSettings
    downloads: DownloadManager
  }
  const regular: Environment = {
    web,
    prefs: normalPrefs,
    sites: new SiteSettings(normalPrefs),
    manager: new BookmarkManager(normalPrefs, update, prefsPath),
    blocker: new AdBlocker(web, normalPrefs, update),
    downloads: createDownloads(),
  }
  let temporary: (Environment & { customThemes: CustomTheme[] }) | undefined

  const installed = process.platform === 'win32' && installedBrowser(app.isPackaged, process.execPath)
  const updateFolder = join(dir, 'updates')
  const browser = new BrowserUpdates({
    version,
    installed,
    auto: normalPrefs.autoUpdate,
    folder: updateFolder,
    changed: () => {
      if (ready && !closing && !win.isDestroyed()) sendState()
    },
    canRestart: () => ready && !closing && !confirmingQuit && !temporary && !pendingCount(),
    quit: () => win.close(),
  })
  if (installed) void cleanSetups(updateFolder)
  const refreshDefaults = () => browser.defaults((url) => app.getApplicationInfoForProtocol(url))
  function canNotify() {
    return (
      ready &&
      !closing &&
      !confirmingQuit &&
      !panel &&
      !suggestions &&
      !tabs.privateMode &&
      !fullscreen.snapshot &&
      !win.isDestroyed() &&
      win.isFocused()
    )
  }
  async function checkInBackground() {
    if (!ready || closing || tabs.privateMode || !browser.state.auto) return
    if ((await browser.poll()) && canNotify()) {
      browser.seen()
      changePanel('update')
    }
  }
  function browserAction(action: Extract<Command, { type: 'browser' }>['action']) {
    if (!ready || !win.isFocused() || (panel !== 'settings' && panel !== 'update')) return
    switch (action) {
      case 'default':
        if (panel === 'settings' && installed)
          void shell
            .openExternal(windowsDefaults)
            .catch(() => message('Open Windows Settings, then Apps and Default apps. Choose Elysium.'))
        break
      case 'release':
        changePanel(null, false)
        tabs.add(releases + '/latest')
        break
      case 'enable':
      case 'disable': {
        if (!installed || panel !== 'settings') return
        const autoUpdate = action === 'enable'
        try {
          writeAtomic(prefsPath, JSON.stringify({ ...normalPrefs, autoUpdate }, null, 2))
          normalPrefs.autoUpdate = autoUpdate
          browser.setAutomatic(autoUpdate)
        } catch {
          message('Couldn’t save your update preference.')
        }
        break
      }
      case 'check':
        void browser.check()
        break
      case 'install':
        void browser.install()
        break
    }
  }

  function current(): Environment {
    return tabs.privateMode ? temporary! : regular
  }
  const fullscreen: Fullscreen = new Fullscreen(
    win,
    () => {
      if (!ready || closing || panel || suggestions || !tabs.active || tabs.active.error) return null
      const page = tabs.active
      return {
        space: tabs.space.id,
        id: page.id,
        url: page.home ? '' : page.url,
        contents: page.home ? undefined : tabs.contents,
      }
    },
    () => {
      if (!ready || closing || win.isDestroyed()) return
      layout()
      sendState()
    },
    () => tabs.focus(),
  )
  const tabs: Tabs = new Tabs(
    win,
    history,
    current,
    endPrivate,
    update,
    shortcut,
    () => {
      if (panel === 'find') {
        tabs.find('')
        panel = null
      }
    },
    fullscreen,
    {
      pick: (point) => {
        if (ready && !closing && win.isFocused() && (!panel || panel === 'find')) {
          changePanel('picker', true, { point })
        }
      },
      target: (tab, url) => signal({ type: 'linkTarget', tab, url }),
      preview: (url, page) => {
        if (!ready || closing || !win.isFocused() || !webURL(url)) return
        if (peek?.page === page) return peek.navigate(url)
        if (
          (panel && panel !== 'find') ||
          suggestions ||
          page !== tabs.active ||
          page.home ||
          page.error ||
          tabs.contents?.getURL() !== page.url
        )
          return
        fullscreen.exit({ focus: false })
        peek = new LinkPreview(win, tabs, url, current(), refreshPreview)
        changePanel('peek')
        peek?.navigate(url)
      },
    },
    (panel, selection) =>
      changePanel(
        panel,
        true,
        panel === 'media' ? tabs.active.id : undefined,
        selection ? { query: selection, matchCase: false } : undefined,
      ),
  )
  let switchSource: number | undefined
  let refocus: { space: string; tab: number } | undefined
  const switcher = new TabSwitcher({
    reveal: () => {
      if (!ready || closing || !win.isFocused() || panel || fullscreen.snapshot) return switcher.reset()
      changePanel('switcher')
    },
    changed: sendState,
    finish: (id) => {
      if (id !== undefined && id !== tabs.active.id && win.isFocused() && tabs.get(id)) {
        // Commit once. Reattaching the old page first would flash it over the new one.
        if (panel === 'switcher') panel = null
        tabs.select(id)
      } else if (panel === 'switcher') changePanel(null, win.isFocused() && switchSource === tabs.active.id)
    },
  })
  function cancelSwitch() {
    if (switcher.cycling && switchSource === tabs.active.id)
      refocus = { space: tabs.space.id, tab: tabs.active.id }
    switcher.reset()
    if (panel === 'switcher' && ready && !closing) changePanel(null, false)
  }
  function refreshHistory() {
    if (ready && !closing && history.refresh()) sendState()
  }
  function maintainTabs() {
    if (!ready || closing) return
    if (history.refresh() || panel === 'memory' || panel === 'cleanup') sendState()
    void tabs.automaticSleep(() => ready && !closing)
  }
  const expiry = setInterval(maintainTabs, 60_000)
  expiry.unref()
  powerMonitor.on('resume', maintainTabs)
  win.on('app-command', (event, key) => {
    if (!ready || closing || (key !== 'browser-backward' && key !== 'browser-forward')) return
    event.preventDefault()
    if (peek) {
      if (key === 'browser-forward') return previewAction('forward')
      return previewAction(peek.snapshot.back ? 'back' : 'close')
    }
    if (panel) {
      if (key === 'browser-backward') changePanel(null)
      return
    }
    if (key === 'browser-backward' && !tabs.active.home) command({ type: 'back' })
    if (key === 'browser-forward') command({ type: 'forward' })
  })
  win.on('focus', () => {
    if (ready && panel === 'settings') void refreshDefaults()
    refreshHistory()
    const source = refocus
    refocus = undefined
    if (
      source &&
      ready &&
      !closing &&
      !panel &&
      source.space === tabs.space.id &&
      source.tab === tabs.active.id
    )
      tabs.focus()
  })
  win.on('resize', layout)
  win.on('maximize', update)
  win.on('unmaximize', update)
  win.on('blur', () => {
    cancelSwitch()
    tabs.clearTarget()
    vault.lock()
    if (previewWidth) {
      previewWidth = undefined
      update()
    }
  })
  const lock = () => {
    cancelSwitch()
    vault.lock()
  }
  powerMonitor.on('suspend', lock)
  powerMonitor.on('lock-screen', lock)
  win.on('close', (event) => {
    if (closing) {
      event.preventDefault()
      return
    }
    if (!quitConfirmed && pendingCount() && !chrome.isCrashed()) {
      event.preventDefault()
      if (confirmingQuit) return
      confirmingQuit = true
      void dialog
        .showMessageBox(win, {
          type: 'question',
          title: 'Downloads in progress',
          message: 'Cancel unfinished downloads and quit Elysium?',
          detail: 'Closing Elysium stops all running and paused downloads, including any in Private.',
          buttons: ['Keep downloading', 'Cancel downloads and quit'],
          defaultId: 0,
          cancelId: 0,
        })
        .then(({ response }) => {
          confirmingQuit = false
          if (response !== 1 || win.isDestroyed()) return
          quitConfirmed = true
          win.close()
        })
        .catch(() => {
          confirmingQuit = false
          message('Finish or cancel your downloads before quitting.')
        })
      return
    }
    closing = true
    ready = false
    onExternalLink = undefined
    browser.dispose()
    clearInterval(updateTimer)
    switcher.reset()
    wallpapers.dismiss()
    printing?.dispose()
    picker?.dispose()
    peek?.dispose()
    capture?.dispose()
    across?.dispose()
    media?.dispose()
    fullscreen.dispose()
    regular.downloads.dispose()
    temporary?.downloads.dispose()
    vault.lock()
    clearInterval(expiry)
    powerMonitor.off('resume', maintainTabs)
    const writes: Promise<void>[] = [history.close()]
    if (catalog.restore && protector && !restorePaused) writes.push(sessions.flush(tabs.layouts()))
    if (savedStore) writes.push(savedStore.flush())
    if (shelf) writes.push(shelf.flush())
    event.preventDefault()
    void Promise.allSettled(writes).then(() => {
      tabs.destroy()
      if (!win.isDestroyed()) win.destroy()
    })
  })
  chrome.on('will-navigate', (event) => event.preventDefault())
  chrome.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || panel !== 'print' || event.url !== 'elysium://shell/print-frame.html')
      event.preventDefault()
  })
  chrome.on('will-attach-webview', (event) => event.preventDefault())
  chrome.setWindowOpenHandler(() => ({ action: 'deny' }))
  chrome.on('before-input-event', shortcut)
  chrome.on('render-process-gone', () => {
    vault.lock()
    win.close()
  })

  // Page titles, network counters and downloads can change many times a second.
  // Keep the last immutable library snapshot while the same panel stays open.
  let sentHistory: { space: string; panel: Panel; entries: State['history'] } | undefined
  let sentLibrary:
    (Pick<Preferences, 'bookmarks' | 'bookmarkFolders'> & { space: string; panel: Panel }) | undefined
  function tabLayout() {
    const saved = current().prefs.tabLayout
    return previewWidth?.space === tabs.space.id ? { ...saved, width: previewWidth.width } : saved
  }
  function barVisible() {
    return showsBookmarks(
      current().prefs.bookmarkBar,
      tabs.active.home,
      !!tabs.visibleSplit,
      panel,
      !!fullscreen.snapshot,
    )
  }
  function state(full = false): State {
    const { prefs, blocker, downloads } = current()
    const { history: visits, ...historyState } = history.snapshot(tabs.space.id)
    return {
      ...historyState,
      browser: browser.state,
      ...wallpapers.snapshot(tabs.space.id),
      spaces: tabs.summaries(),
      previousTab: switcher.previous,
      switcher: panel === 'switcher' ? switcher.snapshot : undefined,
      badges: current().sites.badges,
      customThemes: tabs.privateMode ? temporary!.customThemes : catalog.customThemes,
      space: tabs.space.id,
      restoreAvailable: !!protector,
      restoreError,
      otherTabs: panel === 'commands' ? tabs.otherTabs() : [],
      restoreTabs: catalog.restore,
      tabGroups: tabs.tabGroups,
      groupUndo: tabs.groupUndo,
      groupIntent,
      across: across?.state,
      mediaId: media?.id,
      mediaTab: media?.preferredTab,
      mediaPlaying: tabs.mediaPlaying,
      find: panel === 'find' ? tabs.findOptions : undefined,
      peek: peek?.snapshot,
      trail: trail?.snapshot,
      toolbarId: toolbarPanel?.id,
      hotkeyId: hotkeyPanel?.id,
      picker: picker?.snapshot,
      hiddenId: hiddenPanel?.id,
      hiddenUndo: panel === 'hidden' && !!current().hiddenUndo,
      enginesId: enginePanel?.id,
      savedId: savedLibrary?.id,
      siteId: siteSource?.id,
      captureId: capture?.id,
      printId: printing?.id,
      cleanup: cleanup?.snapshot,
      memory: panel === 'memory' || panel === 'cleanup' ? tabs.memoryRows() : [],
      memoryIntent,
      recoveryReader: readingSource?.copy?.id,
      tabs: tabs.pages.map((page) => {
        const tab = tabs.snapshot(page)
        if (tab.error) tab.recovery = recovery.snapshot(page)
        return tab
      }),
      active: tabs.active.id,
      split: tabs.split,
      protection: blocker.snapshot(tabs.active.home ? undefined : tabs.contents, panel === 'blocker'),
      maximized: win.isMaximized(),
      fullscreen: fullscreen.snapshot,
      prefs: {
        ...prefs,
        hiddenElements: full || panel === 'hidden' || panel === 'blocker' ? prefs.hiddenElements : [],
        siteRules: full || panel === 'sites' ? prefs.siteRules : [],
        theme: tabs.space.theme,
        tabLayout: tabLayout(),
        bookmarks:
          full || panel === 'bookmarks' || panel === 'bar' || panel === 'commands' ? prefs.bookmarks : [],
        bookmarkFolders: full || panel === 'bookmarks' || panel === 'bar' ? prefs.bookmarkFolders : [],
      },
      starred: !tabs.active.home && current().manager.starred(tabs.active.url),
      bookmarkUndo: current().manager.canUndo,
      barView,
      bar: barVisible() ? current().manager.bar(tabs.active.home ? '' : tabs.active.url) : undefined,
      favoriteLinks:
        tabs.active.home && prefs.links && prefs.favoriteShortcuts ? current().manager.favoriteLinks : [],
      panel,
      downloads: full || panel === 'downloads' ? downloads.items : [],
      downloadCount: downloads.activeCount,
      history: panel === 'history' || panel === 'commands' ? visits : [],
      recentlyClosed: panel === 'history' ? tabs.recent() : [],
      vault: vault.status,
      matches: tabs.matches,
    }
  }
  function layout() {
    if (!ready || win.isDestroyed()) return
    if (suggestions?.id !== tabs.active.id || panel) suggestions = undefined
    const covered = panel !== null && panel !== 'find' && panel !== 'picker'
    if (covered || previewWidth?.space !== tabs.space.id) previewWidth = undefined
    tabs.layout(covered, panel === 'find', suggestions?.height, tabLayout(), barVisible())
    peek?.layout()
  }
  function activeSite() {
    return !tabs.active.home && !tabs.active.error ? siteHost(tabs.active.url) : undefined
  }

  function validSiteSource() {
    return (
      siteSource &&
      siteSource.space === tabs.space.id &&
      siteSource.tab === tabs.active.id &&
      siteSource.revision === tabs.siteRevision &&
      siteSource.url === tabs.active.url &&
      siteSource.host === activeSite()
    )
  }

  function update() {
    if (!ready || win.isDestroyed()) return
    switcher.sync(
      tabs.space.id,
      tabs.pages.map((tab) => tab.id),
      tabs.active.id,
    )
    if (panel === 'switcher' && !switcher.snapshot) return changePanel(null)
    fullscreen.sync()
    const split = tabs.visibleSplit
    const visible =
      panel && panel !== 'find'
        ? []
        : split
          ? tabs.pages.filter((page) => split.ids.includes(page.id))
          : [tabs.active]
    recovery.sync(visible, tabs.privateMode)
    if (wallpapers.space !== tabs.space.id) {
      void wallpapers.select(tabs.space.id).then(() => {
        if (ready && !win.isDestroyed()) sendState()
      })
      if (panel === 'wallpaper') return changePanel(null)
    }
    if (media && media.space !== tabs.space.id) return changePanel(null)
    if (across && across.space !== tabs.space.id) return changePanel(null)
    if (panel === 'find' && (tabs.active.home || tabs.active.error)) return changePanel(null)
    if (picker && !picker.valid()) return changePanel(null)
    if (hiddenPanel && hiddenPanel.space !== tabs.space.id) return changePanel(null)
    if (peek && !peek.valid()) return changePanel(null)
    if (trail && !trail.valid()) return changePanel(null)
    if (cleanup && !cleanup.valid()) return changePanel(null)
    if (hotkeyPanel && hotkeyPanel.space !== tabs.space.id) return changePanel(null)
    if (toolbarPanel && toolbarPanel.space !== tabs.space.id) return changePanel(null)
    if (enginePanel && enginePanel.space !== tabs.space.id) return changePanel(null)
    if (savedLibrary && savedLibrary.space !== tabs.space.id) return changePanel(null)
    if (siteSource && !validSiteSource()) return changePanel(null)
    if ((printing && !printing.valid()) || (capture && !capture.valid())) return changePanel(null)
    if (
      readingSource &&
      (readingSource.space !== tabs.space.id ||
        (panel === 'reader' &&
          (readingSource.id !== tabs.active.id ||
            tabs.active.url !== readingSource.url ||
            tabs.active.home ||
            (readingSource.copy
              ? tabs.privateMode || !tabs.active.error || tabs.active.failure !== readingSource.copy.failure
              : tabs.active.error))))
    ) {
      changePanel(null)
      return
    }
    layout()
    if (catalog.restore && !restorePaused && !restoreError) sessions.schedule(() => tabs.layouts())
    sendState()
  }
  function sendState() {
    const next = state()
    if (panel === 'history' || panel === 'commands') {
      if (
        sentHistory?.panel === panel &&
        sentHistory.space === next.space &&
        sentHistory.entries === next.history
      ) {
        next.reuseHistory = true
        next.history = []
      } else sentHistory = { space: next.space, panel, entries: next.history }
    } else sentHistory = undefined
    if (panel === 'bookmarks' || panel === 'bar' || panel === 'commands') {
      const { bookmarks, bookmarkFolders } = current().prefs
      if (
        sentLibrary?.panel === panel &&
        sentLibrary.space === next.space &&
        sentLibrary.bookmarks === bookmarks &&
        sentLibrary.bookmarkFolders === bookmarkFolders
      ) {
        next.reuseBookmarks = true
        next.prefs.bookmarks = []
        next.prefs.bookmarkFolders = []
      } else sentLibrary = { panel, space: next.space, bookmarks, bookmarkFolders }
    } else sentLibrary = undefined
    chrome.send('state', next)
  }
  function signal(event: Signal) {
    if (!chrome.isDestroyed()) chrome.send('signal', event)
  }
  function message(text: string) {
    if (ready && fullscreen.snapshot) fullscreen.reveal()
    signal({ type: 'message', text })
  }
  function changePanel(
    next: Panel | null,
    focusPage = true,
    intent?:
      GroupIntent | CleanupIntent | { point: { x: number; y: number } } | { copy: RecoveryCopy } | number,
    seed?: FindOptions,
    direction: TrailDirection = 'all',
  ) {
    if (next === 'settings') {
      browser.seen()
      void refreshDefaults()
    }
    if (next === 'wallpaper' && tabs.privateMode) return message('Pictures are unavailable in Private.')
    if (next === 'saved' && tabs.privateMode) return message('Saved sessions are unavailable in Private.')
    if (next === 'readingList' && tabs.privateMode)
      return message('Saved articles are unavailable in Private.')
    const copy = next === 'reader' && typeof intent === 'object' && 'copy' in intent ? intent.copy : undefined
    if (next === 'reader' && (tabs.active.home || (tabs.active.error && !copy)))
      return message('Open an article first.')
    if (
      copy &&
      (tabs.privateMode || !shelf || tabs.active.failure !== copy.failure || tabs.active.url !== copy.url)
    )
      return
    if (next === 'vault' && tabs.privateMode) return message('Passwords are unavailable in Private.')
    if (next === 'find' && (tabs.active.home || tabs.active.error)) return
    const previous = panel
    if (next === 'switcher') {
      if (!switcher.cycling) switchSource = previous || !chrome.isFocused() ? tabs.active.id : undefined
      switcher.open(current().prefs.switchMode)
    } else switcher.reset()
    if (enginePanel?.resumeSearch === tabs.active.id && enginePanel?.space === tabs.space.id && !next)
      focusPage = false
    if (previous !== next) {
      if (next === 'picker') {
        const wc = tabs.contents
        const url = tabs.active.url
        const host = activeSite()
        const source = tabs.active
        const space = tabs.space.id
        const revision = tabs.siteRevision
        const { prefs } = current()
        if (!wc || wc.isDestroyed() || !host || wc.getURL() !== url || wc.isLoadingMainFrame())
          return message('Wait for a web page to finish loading first.')
        if (!prefs.adBlock || prefs.allowedSites.includes(host))
          return message('Turn on blocking for this site first.')
        picker = new ElementPicker(
          wc,
          host,
          () =>
            ready &&
            !closing &&
            panel === 'picker' &&
            tabs.space.id === space &&
            tabs.active === source &&
            tabs.contents === wc &&
            !source.home &&
            !source.error &&
            source.url === url &&
            wc.getURL() === url &&
            !wc.isLoadingMainFrame() &&
            tabs.siteRevision === revision &&
            prefs.adBlock &&
            !prefs.allowedSites.includes(host),
          sendState,
        )
      }
      if (next === 'print' || next === 'capture') {
        const page = tabs.active
        const url = page.url
        const wc = tabs.contents
        const space = tabs.space.id
        if (!wc || wc.isDestroyed() || page.home || page.error || !webURL(url))
          return message(next === 'print' ? 'Open a web page to print.' : 'Open a web page to capture.')
        if (wc.getURL() !== url || wc.isLoadingMainFrame())
          return message('Wait for the page to finish loading, then try again.')
        const currentPage = () =>
          ready &&
          !closing &&
          panel === next &&
          tabs.active === page &&
          tabs.contents === wc &&
          !page.home &&
          !page.error &&
          page.url === url &&
          wc.getURL() === url &&
          tabs.space.id === space
        const dismiss = () => changePanel(null)
        if (next === 'print') printing = new PrintSession(win, wc, page.title, currentPage, dismiss)
        else capture = new CaptureSession(win, wc, page.title, currentPage, dismiss)
      }
      if (previous === 'picker') {
        picker?.dispose()
        picker = undefined
      }
      hiddenPanel = next === 'hidden' ? { id: randomUUID(), space: tabs.space.id } : undefined
      if (previous === 'peek') {
        const previousPreview = peek
        peek = undefined
        previousPreview?.dispose()
      }
      if (previous === 'capture') {
        capture?.dispose()
        capture = undefined
      }
      if (previous === 'print') {
        printing?.dispose()
        printing = undefined
      }
      if (previous === 'wallpaper') wallpapers.dismiss()
      if (next === 'wallpaper') wallpapers.begin()
      if (previous === 'history') history.dismiss()
      if (previous === 'bookmarks') {
        regular.manager.dismiss()
        temporary?.manager.dismiss()
      }
      media?.dispose()
      media =
        next === 'media'
          ? new MediaControls(tabs, typeof intent === 'number' ? intent : undefined)
          : undefined
      across?.dispose()
      across =
        next === 'across'
          ? new AcrossSearch(tabs, seed ?? (previous === 'find' ? tabs.findOptions : undefined))
          : undefined
      if (next === 'find' && seed) tabs.findOptions = seed
      if (previous === 'saved') savedStore?.dismiss()
      hotkeyPanel = next === 'hotkeys' ? { id: randomUUID(), space: tabs.space.id } : undefined
      toolbarPanel =
        next === 'toolbar' || next === 'menu' ? { id: randomUUID(), space: tabs.space.id } : undefined
      enginePanel = next === 'engines' ? { id: randomUUID(), space: tabs.space.id } : undefined
      savedLibrary = next === 'saved' ? new SavedLibrary(tabs) : undefined
      siteSource =
        next === 'sites'
          ? {
              id: randomUUID(),
              space: tabs.space.id,
              tab: tabs.active.id,
              host: activeSite(),
              url: tabs.active.url,
              revision: tabs.siteRevision,
            }
          : undefined
      readingSource =
        next === 'reader' || next === 'readingList'
          ? { id: tabs.active.id, url: tabs.active.url, space: tabs.space.id, copy }
          : undefined
      readingGeneration++
      reader = undefined
    }
    trail = next === 'trail' ? createTrail(tabs, direction) : undefined
    const intentObject = typeof intent === 'object' ? intent : undefined
    groupIntent =
      next === 'groups' &&
      intentObject &&
      !('anchor' in intentObject) &&
      !('point' in intentObject) &&
      !('copy' in intentObject)
        ? intentObject
        : undefined
    cleanup =
      next === 'cleanup'
        ? new TabCleanup(tabs, intentObject && 'anchor' in intentObject ? intentObject : undefined)
        : undefined
    memoryIntent = next === 'memory' && typeof intent === 'number' ? intent : undefined
    panel = next
    if (previous === 'vault' && next !== 'vault') vault.lock()
    if (previous === 'find' && next !== 'find') tabs.find('')
    if (next) chrome.focus()
    update()
    if (next === 'picker' && previous !== next)
      picker?.begin(intentObject && 'point' in intentObject ? intentObject.point : undefined)
    if (next === 'find' && seed) tabs.find(seed.query, undefined, seed.matchCase)
    if (!next && focusPage) tabs.focus()
  }
  function saveCatalog(next = catalog) {
    try {
      writeAtomic(join(dir, 'spaces.json'), JSON.stringify(next, null, 2))
      return true
    } catch {
      message('Could not save your Spaces settings.')
      return false
    }
  }

  function switchSpace(id: string, create?: SpaceMeta) {
    if (id !== 'private') {
      if (!catalog.spaces.some((space) => space.id === id)) return
      catalog.current = id
      saveCatalog()
    }
    tabs.chooseSpace(id, create)
    changePanel(null)
  }

  function openPrivate() {
    if (!temporary) {
      const privateWeb = session.fromPartition('private-' + randomUUID(), { cache: false })
      restrict(privateWeb)
      const prefs = {
        ...structuredClone({
          ...normalPrefs,
          toolbar: privateToolbar(normalPrefs.toolbar),
          engine: engineFor(normalPrefs.engine)?.id ?? ('Google' as const),
          customEngines: [],
          bookmarks: [],
          bookmarkFolders: [],
          siteRules: [],
          allowedSites: [],
          hiddenElements: [],
        }),
        adBlock: true,
        theme: 'Graphite' as const,
      }
      temporary = {
        customThemes: [],
        web: privateWeb,
        sites: new SiteSettings(prefs),
        prefs,
        manager: new BookmarkManager(prefs, update),
        blocker: new AdBlocker(privateWeb, prefs, update),
        downloads: createDownloads(),
      }
      watchDownloads(privateWeb, temporary.downloads)
    }
    vault.lock()
    switchSpace('private', { id: 'private', name: 'Private', icon: 'Orbit', theme: 'Graphite' })
  }

  function endPrivate() {
    if (!temporary) return
    const old = temporary
    old.downloads.dispose()
    switcher.remove('private')
    tabs.discardPrivate(catalog.current)
    temporary = undefined
    changePanel(null)
    old.web.webRequest.onBeforeRequest(null)
    old.web.removeAllListeners('will-download')
    void Promise.allSettled([old.web.clearData(), old.web.clearAuthCache(), old.web.closeAllConnections()])
  }

  function save() {
    if (tabs.privateMode) return update()
    try {
      writeAtomic(prefsPath, JSON.stringify(normalPrefs, null, 2))
    } catch {
      message('Could not save your preferences.')
    }
    update()
  }
  function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
    return (
      !chrome.isDestroyed() &&
      event.sender === chrome &&
      event.senderFrame === chrome.mainFrame &&
      event.senderFrame.url === shellURL
    )
  }
  ipcMain.handle('searchData', (event, id, fromPanel) => {
    if (!trusted(event) || id !== tabs.active.id || fromPanel !== panel || closing)
      return { otherTabs: [], history: [] }
    if (panel) changePanel(null, false)
    const bookmarks = current().prefs.bookmarks
    if (tabs.privateMode) return { otherTabs: [], history: [], bookmarks }
    return {
      otherTabs: tabs.otherTabs(),
      history: recentLinks(history.snapshot(tabs.space.id).history),
      bookmarks,
    }
  })
  ipcMain.handle('state', (event) => (trusted(event) ? state(true) : null))
  function applySiteChange(request: SiteRequest): SiteResult {
    const { prefs, blocker, sites } = current()
    const next = changeSite(prefs, activeSite(), request)
    if ('error' in next) return next
    if (!tabs.privateMode) {
      try {
        writeAtomic(prefsPath, JSON.stringify({ ...prefs, ...next }, null, 2))
      } catch {
        return { error: 'Could not save your site settings. No changes were applied.' }
      }
    }
    const exceptionsChanged = next.allowedSites !== prefs.allowedSites
    Object.assign(prefs, next)
    sites.rebuild()
    tabs.refreshSiteSettings(request)
    if (exceptionsChanged) blocker.refresh()
    update()
    return {}
  }

  function storeHidden(rules: HiddenRule[], undo = false): HiddenResult {
    const environment = current()
    const { prefs, blocker } = environment
    if (!tabs.privateMode) {
      try {
        writeAtomic(prefsPath, JSON.stringify({ ...prefs, hiddenElements: rules }, null, 2))
      } catch {
        return { error: 'Could not save your rules. Check available disk space and try again.' }
      }
    }
    environment.hiddenUndo = undo ? undefined : prefs.hiddenElements
    prefs.hiddenElements = rules
    blocker.refresh()
    sendState()
    return {}
  }
  ipcMain.handle('hidden', (event, id: unknown, request: unknown): HiddenResult => {
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      panel !== 'hidden' ||
      !hiddenPanel ||
      id !== hiddenPanel.id ||
      hiddenPanel.space !== tabs.space.id
    )
      return { error: 'Reopen Hidden elements in this Space.' }
    const { prefs, hiddenUndo } = current()
    const next = editHidden(prefs.hiddenElements, hiddenUndo, request)
    if ('error' in next) return next
    const saved = storeHidden(next.rules, next.undo)
    return saved.error ? saved : { message: next.message }
  })
  ipcMain.handle('pick', async (event, id: unknown, request: unknown): Promise<HiddenResult> => {
    const view = picker
    if (!trusted(event) || !view || view.snapshot.id !== id || !view.valid())
      return { error: 'Open the element picker on this page first.' }
    return view.run(request, (host, selector) => {
      if (picker !== view || !view.valid()) return { error: 'The page changed. Try again.' }
      const rules = addHidden(current().prefs.hiddenElements, host, selector)
      if (!Array.isArray(rules)) return rules
      const result = storeHidden(rules)
      if (!result.error) {
        changePanel(null)
        message('Element hidden. Manage rules from the shield.')
      }
      return result
    })
  })

  ipcMain.handle('media', async (event, id: string, request: MediaRequest): Promise<MediaResult> => {
    const controls = media
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      !controls ||
      controls.id !== id ||
      panel !== 'media' ||
      controls.space !== tabs.space.id
    )
      return { error: 'Reopen Media controls to continue.' }
    try {
      return await controls.run(request, (page) => {
        // Home covers a live page until Forward or an explicit jump to that player.
        page.home = false
        if (tabs.get(page.id)) tabs.select(page.id)
        else {
          const destination = tabs.jumpTab(page.id)
          if (destination) {
            catalog.current = destination
            saveCatalog()
          }
        }
        changePanel(null)
      })
    } catch {
      return { error: 'Could not update media. Refresh and try again.' }
    }
  })

  ipcMain.handle('across', async (event, id: string, request: AcrossRequest): Promise<AcrossResult> => {
    const search = across
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      !search ||
      search.id !== id ||
      panel !== 'across' ||
      search.space !== tabs.space.id
    )
      return { error: 'Reopen Find across tabs to continue.' }
    try {
      return await search.run(request, (tab, options) => {
        tabs.select(tab)
        changePanel('find', true, undefined, options)
      })
    } catch {
      return { error: 'Could not search these pages. Refresh and try again.' }
    }
  })

  ipcMain.handle('saved', async (event, id: string, request: SavedRequest): Promise<SavedResult> => {
    const library = savedLibrary
    const valid = () =>
      ready &&
      !closing &&
      panel === 'saved' &&
      savedLibrary === library &&
      library?.space === tabs.space.id &&
      !tabs.privateMode
    if (
      !trusted(event) ||
      !library ||
      library.id !== id ||
      !valid() ||
      !request ||
      typeof request !== 'object'
    )
      return { error: 'Reopen Saved sessions to continue.' }
    if (!savedStore) return { error: 'Windows protection is unavailable.' }
    return library.run(request, savedStore, valid, catalog, saveCatalog, (text) => {
      if (panel === 'saved') changePanel(null)
      if (text) message(text)
    })
  })

  ipcMain.handle('sites', (event, id: string, request: SiteRequest): SiteResult => {
    if (
      !trusted(event) ||
      closing ||
      panel !== 'sites' ||
      !siteSource ||
      siteSource.id !== id ||
      !validSiteSource()
    )
      return { error: 'Reopen Site controls to change settings for this page.' }
    return applySiteChange(request)
  })
  ipcMain.handle('capture', async (event, id: string, request: CaptureRequest): Promise<CaptureResult> => {
    const job = capture
    if (!trusted(event) || !job || job.id !== id || panel !== 'capture' || closing)
      return { error: 'Open Page capture on the page you want to capture.' }
    const result = await job.handle(request, () => tabs.stageCapture())
    if (job !== capture || !job.valid()) return { error: 'This preview is no longer open.' }
    if (result.saved) message('PNG saved.')
    if (result.copied) message('Image copied.')
    return result
  })
  ipcMain.handle('print', async (event, id: string, request: PrintRequest): Promise<PrintResult> => {
    const job = printing
    if (!trusted(event) || !job || job.id !== id || panel !== 'print' || closing)
      return { error: 'Open Print on the page you want to print.' }
    const result = await job.handle(request)
    if (job !== printing || !job.valid()) return { error: 'This print preview is no longer open.' }
    if (result.saved) message('PDF saved.')
    if (result.printed) message('Sent to the printer.')
    return result
  })
  ipcMain.handle('cleanup', async (event, id: unknown, request: unknown): Promise<CleanupResult> => {
    const view = cleanup
    const currentPanel = () => ready && !closing && panel === 'cleanup' && cleanup === view
    if (!trusted(event) || !view || id !== view.id || !currentPanel())
      return { error: 'Reopen Tab cleanup in this Space.' }
    try {
      return await view.run(request, currentPanel, sendState)
    } catch {
      return { error: 'Unable to finish cleanup. Review the open tabs before trying again.' }
    }
  })
  ipcMain.handle('memoryUsage', (event): number | null => {
    if (!trusted(event) || closing || panel !== 'memory') return null
    // Use one total. A renderer process can be shared by multiple tabs.
    try {
      const metrics = app.getAppMetrics()
      let kilobytes = 0
      for (const { memory } of metrics) {
        const value = memory.privateBytes
        if (value === undefined || !Number.isSafeInteger(value) || value < 0) return null
        kilobytes += value
      }
      return kilobytes > 0 ? Math.round(kilobytes / 1024) : null
    } catch {
      return null
    }
  })
  ipcMain.handle('memory', async (event, space: string, request: MemoryRequest): Promise<MemoryResult> => {
    const currentPanel = () => ready && !closing && panel === 'memory' && space === tabs.space.id
    if (!trusted(event) || !currentPanel() || !request) return { error: 'Reopen Memory saver in this Space.' }
    if (request.type !== 'timer') return tabs.memoryChange(request, currentPanel)
    const sleepMinutes = request.minutes
    if (!isSleepMinutes(sleepMinutes)) return { error: 'Choose an available delay.' }
    if (!tabs.privateMode) {
      const spaces = catalog.spaces.map((item) => (item === tabs.space ? { ...item, sleepMinutes } : item))
      if (!saveCatalog({ ...catalog, spaces })) return { error: 'Could not save your sleep timer.' }
    }
    tabs.space.sleepMinutes = sleepMinutes
    sendState()
    return {
      message: sleepMinutes ? 'Automatic sleep enabled in this Space.' : 'Automatic sleep turned off.',
    }
  })
  ipcMain.handle('wallpaper', async (event, id: string, request: WallpaperAction) => {
    const active = () =>
      ready && !closing && panel === 'wallpaper' && !tabs.privateMode && tabs.space.id === wallpapers.space
    if (!trusted(event) || !active()) return { error: 'Reopen the background editor in this Space.' }
    const result = await wallpapers.run(id, request, async () => {
      const selection = await dialog.showOpenDialog(win, {
        title: 'Choose a background',
        properties: ['openFile'],
        filters: [{ name: 'Still pictures', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      })
      return selection.canceled ? undefined : selection.filePaths[0]
    })
    if (result.saved && active()) {
      changePanel(null)
      message(request.type === 'remove' ? 'Background removed.' : 'Background saved for this Space.')
    }
    return result
  })
  function applyEngines(request: EngineRequest): EngineResult {
    const { prefs } = current()
    const result = changeEngines(prefs, request)
    if ('error' in result) return result
    if (!tabs.privateMode) {
      try {
        writeAtomic(prefsPath, JSON.stringify({ ...prefs, ...result.next }, null, 2))
      } catch {
        return { error: 'Could not save search engines. Check available disk space and try again.' }
      }
    }
    Object.assign(prefs, result.next)
    update()
    return { id: result.id }
  }
  function refreshPreview() {
    if (!ready || closing || !peek || panel !== 'peek') return
    if (!peek.valid()) return changePanel(null)
    peek.layout()
    sendState()
  }
  function previewAction(action: PeekAction) {
    const live = peek
    if (!ready || closing || panel !== 'peek' || !live?.valid()) return
    return live
      .action(action, () => changePanel(null))
      .catch(() => {
        if (peek === live) live.message('Unable to complete that action.')
      })
  }
  ipcMain.handle('peek', (event, id: unknown, action: unknown) => {
    if (!trusted(event) || !peek || peek.id !== id || !isPeekAction(action)) return
    return previewAction(action)
  })
  ipcMain.handle('trail', (event, id: string, request: unknown) => {
    if (!trusted(event) || !ready || closing || panel !== 'trail' || !trail || trail.snapshot.id !== id)
      return { error: 'Reopen Tab history to choose a page.' }
    return trail.choose(request, () => changePanel(null, false))
  })
  ipcMain.handle('hotkeys', (event, id: unknown, value: unknown) => {
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      !hotkeyPanel ||
      panel !== 'hotkeys' ||
      id !== hotkeyPanel.id ||
      hotkeyPanel.space !== tabs.space.id
    )
      return { error: 'Reopen Keyboard shortcuts to make changes.' }
    if (!validHotkeys(value)) return { error: 'Choose a different, available shortcut for each tool.' }
    const hotkeys = readHotkeys(value)
    const { prefs } = current()
    if (!tabs.privateMode) {
      try {
        writeAtomic(prefsPath, JSON.stringify({ ...prefs, hotkeys }, null, 2))
      } catch {
        return { error: 'Could not save your shortcuts. Check available disk space and try again.' }
      }
    }
    prefs.hotkeys = hotkeys
    sendState()
    return {}
  })
  ipcMain.handle('toolbar', (event, id: string, value: unknown) => {
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      !toolbarPanel ||
      toolbarPanel.id !== id ||
      toolbarPanel.space !== tabs.space.id
    )
      return { error: 'Reopen the menu or toolbar editor to make changes.' }

    const { prefs } = current()
    let toolbar = value
    if (panel === 'menu' && toolbarAllowed(value, tabs.privateMode)) {
      // Apply a single pin to the most recent layout, even on rapid repeated clicks.
      toolbar = prefs.toolbar.includes(value)
        ? prefs.toolbar.filter((item) => item !== value)
        : [...prefs.toolbar, value]
    } else if (panel !== 'toolbar') return { error: 'Choose a tool from the menu.' }

    if (!validToolbar(toolbar, tabs.privateMode))
      return { error: 'Choose up to ' + maxToolbar + ' different tools for this toolbar.' }
    if (!tabs.privateMode) {
      try {
        writeAtomic(prefsPath, JSON.stringify({ ...prefs, toolbar }, null, 2))
      } catch {
        return { error: 'Could not save your toolbar. Check available disk space and try again.' }
      }
    }
    prefs.toolbar = toolbar
    if (panel === 'toolbar') changePanel(null)
    else sendState()
    return {}
  })
  ipcMain.handle('engines', (event, id: string, request: EngineRequest): EngineResult => {
    if (
      !trusted(event) ||
      !ready ||
      closing ||
      panel !== 'engines' ||
      !enginePanel ||
      enginePanel.id !== id ||
      enginePanel.space !== tabs.space.id
    )
      return { error: 'Reopen Search engines to make changes.' }
    return applyEngines(request)
  })
  ipcMain.handle('themes', (event, space: string, request: ThemeRequest): ThemeResult => {
    if (!trusted(event) || closing || panel !== 'themes' || space !== tabs.space.id)
      return { error: 'Reopen Customize in this Space.' }
    const library = tabs.privateMode
      ? { customThemes: temporary!.customThemes, spaces: [tabs.space] }
      : catalog
    const next = changeThemes(library, space, request)
    if ('error' in next) return next
    if (tabs.privateMode) temporary!.customThemes = next.customThemes
    else {
      if (!saveCatalog({ ...catalog, ...next }))
        return { error: 'Could not save your theme. Your changes have not been applied.' }
      catalog.customThemes = next.customThemes
    }
    // Tabs hold references to the original Space objects.
    library.spaces.forEach((meta, i) => {
      meta.theme = next.spaces[i].theme
    })
    update()
    return {}
  })
  ipcMain.handle('history', async (event, space: string, request: HistoryRequest): Promise<HistoryResult> => {
    if (
      !trusted(event) ||
      closing ||
      tabs.privateMode ||
      panel !== 'history' ||
      space !== tabs.space.id ||
      !request
    )
      return { error: 'Open history in this Space first.' }
    const result = await history.edit(space, request)
    if (!result.error && (request.type === 'clear' || (request.type === 'setDays' && request.days === 0))) {
      tabs.clearClosed(space)
      regular.blocker.resetCounts()
    }
    if (!closing && ready) sendState()
    return result
  })
  ipcMain.handle('tabGroups', (event, space: string, request: GroupChange): GroupResult => {
    if (!trusted(event) || closing || space !== tabs.space.id || !request)
      return { error: 'Open the current Space first.' }
    if (request.type === 'openFolder') {
      const { bookmarks, bookmarkFolders } = current().prefs
      const { path } = request
      if (
        (panel !== 'bookmarks' && panel !== 'bar') ||
        !Array.isArray(path) ||
        !path.length ||
        path.length > 12 ||
        !bookmarkFolders.some(
          (folder) => folder.length === path.length && folder.every((name, i) => name === path[i]),
        )
      )
        return { error: 'Choose a bookmark folder.' }
      const links = bookmarks.filter((item) => path.every((name, i) => item.folder?.[i] === name))
      const result = tabs.openFolder(path.at(-1)!, links)
      if (!result.error) changePanel(null)
      return result
    }
    if (panel !== 'groups' && !['toggle', 'move', 'reorder'].includes(request.type))
      return { error: 'Open Tab groups first.' }
    if (request.type === 'save') {
      const group = tabs.tabGroups.find((item) => item.id === request.id)
      if (!group) return { error: 'This group is no longer available.' }
      const pages = tabs.pages.filter((page) => page.group === group.id)
      return current().manager.saveTabs(pages, [group.name])
    }
    const result = tabs.updateGroup(request)
    if (request.type === 'newTab' && !result.error) {
      changePanel(null)
      chrome.focus()
      signal({ type: 'location', tab: tabs.active.id })
    }
    return result
  })
  function setBarMode(mode: BookmarkBarMode): BookmarkResult {
    if (mode !== 'off' && mode !== 'home' && mode !== 'always')
      return { error: 'Choose a bookmarks bar setting.' }
    const { prefs } = current()
    if (prefs.bookmarkBar !== mode) {
      if (!tabs.privateMode) {
        try {
          writeAtomic(prefsPath, JSON.stringify({ ...prefs, bookmarkBar: mode }, null, 2))
        } catch {
          return { error: 'Could not save your bookmarks bar setting.' }
        }
      }
      prefs.bookmarkBar = mode
    }
    if (panel === 'bar' || panel === 'commands' || panel === 'menu') changePanel(null)
    else update()
    return {}
  }

  function favoritePage(): BookmarkResult {
    const { home, url, error, title } = tabs.active
    if (home || error || !webURL(url)) return { error: 'Open a web page to add it to favorites.' }
    const { manager } = current()
    return manager.setFavorite(url, !manager.bar(url).favorite, title)
  }

  function barAction(req: BookmarkBarRequest): BookmarkResult {
    if (req.type === 'mode' && (panel === 'themes' || panel === 'bookmarks' || barVisible()))
      return setBarMode(req.mode)
    if (!barVisible()) return { error: 'Open the bookmarks bar first.' }
    const { manager, prefs } = current()
    const active = tabs.active
    switch (req.type) {
      case 'context': {
        const { url } = req
        const { favorites } = manager.bar('')
        if (url !== undefined && !favorites.some((item) => item.url === url))
          return { error: 'Choose a visible favorite.' }
        const source = panel
        const valid = () =>
          ready &&
          !closing &&
          panel === source &&
          tabs.active === active &&
          manager === current().manager &&
          barVisible()
        const entries = bookmarkBarMenu(
          prefs.bookmarkBar,
          url,
          favorites[0]?.url,
          (command) => {
            if (valid()) reportBar(barAction(command))
          },
          () => {
            if (valid()) changePanel('bookmarks')
          },
        )
        Menu.buildFromTemplate(entries).popup({ window: win })
        return {}
      }
      case 'open': {
        const { url, target } = req
        if (
          !manager.starred(url) ||
          !webURL(url) ||
          !['current', 'new', 'background', 'split'].includes(target)
        )
          return { error: 'Choose a saved bookmark to open.' }
        if (target === 'background') {
          tabs.add(url, false, active.id)
          return { message: 'Opened in a background tab.' }
        }
        if (panel) changePanel(null, false)
        if (target === 'new') tabs.add(url, true, active.id)
        else if (target === 'split') tabs.pair(undefined, url)
        else tabs.navigate(url)
        return {}
      }
      case 'favorite': {
        const { url, value } = req
        const title = !active.home && !active.error && active.url === url ? active.title : undefined
        return manager.setFavorite(url, value, title)
      }
      case 'reorder':
        return manager.reorder(req.url, req.to)
      default:
        return { error: 'Unknown bookmarks bar action.' }
    }
  }
  function reportBar(result: BookmarkResult) {
    const text = result.error ?? result.message
    if (text) message(text)
    return result
  }
  ipcMain.handle(
    'bookmarkBar',
    (event, space: string, tab: number, req: BookmarkBarRequest): BookmarkResult => {
      if (!trusted(event) || !ready || closing || !req || space !== tabs.space.id || tab !== tabs.active.id)
        return { error: 'Choose the current tab first.' }
      return reportBar(barAction(req))
    },
  )

  ipcMain.handle('bookmarks', async (event, request: BookmarkRequest): Promise<BookmarkResult> => {
    if (!trusted(event) || !request || closing || panel !== 'bookmarks')
      return { error: 'Open Bookmarks first.' }
    const manager = current().manager
    return manager.run(request, {
      pages: tabs.pages,
      openTab: (url) => tabs.add(url, false),
      async pickFile(save) {
        const filters = [{ name: 'Bookmarks HTML', extensions: ['html', 'htm'] }]
        const result = save
          ? await dialog.showSaveDialog(win, {
              title: 'Export bookmarks',
              defaultPath: 'Elysium Bookmarks.html',
              filters,
              properties: ['showOverwriteConfirmation'],
            })
          : await dialog.showOpenDialog(win, { title: 'Import bookmarks', filters, properties: ['openFile'] })
        if (result.canceled || closing || panel !== 'bookmarks' || manager !== current().manager) return
        return 'filePaths' in result ? result.filePaths[0] : result.filePath
      },
    })
  })
  ipcMain.on('command', (event, cmd: Command) => {
    if (trusted(event) && cmd) command(cmd)
  })
  ipcMain.handle('reading', async (event, request: ReadingRequest): Promise<ReadingResult> => {
    if (!trusted(event) || closing || !request || (panel !== 'reader' && panel !== 'readingList')) return {}
    const page = tabs.active
    const copy = readingSource?.copy
    if (request.type === 'recover') {
      if (
        !copy ||
        panel !== 'reader' ||
        copy.id !== request.id ||
        page.failure !== copy.failure ||
        copy.url !== page.url ||
        page.home ||
        !page.error ||
        tabs.privateMode ||
        !shelf
      )
        return {}
      const generation = ++readingGeneration
      reader = undefined
      try {
        const result = await shelf.open(copy.book)
        if (
          closing ||
          generation !== readingGeneration ||
          page !== tabs.active ||
          page.failure !== copy.failure ||
          copy.url !== page.url ||
          readingSource?.copy !== copy ||
          tabs.privateMode
        )
          return {}
        if (result.article.url !== copy.url || result.book.url !== copy.url)
          return { error: 'The saved address has changed.' }
        reader = { token: randomUUID(), article: result.article, bookId: result.book.id }
        return { ...result, reader: reader.token }
      } catch {
        return { error: 'Could not open this saved copy. Check your Reading list.' }
      }
    }
    if (request.type === 'extract' || request.type === 'open' || request.type === 'list') {
      if (copy) return {}
      if (request.type === 'open' && panel === 'reader' && (!reader?.changed || reader.bookId !== request.id))
        return {}
      if (
        (request.type === 'list' && panel !== 'readingList') ||
        (request.type === 'extract' && panel !== 'reader')
      )
        return {}
      readingGeneration++
      reader = undefined
    }
    const generation = readingGeneration
    const same = () => generation === readingGeneration && page === tabs.active && !closing
    try {
      if (request.type === 'extract' && panel === 'reader') {
        const article = await tabs.readArticle(same)
        if (!same()) return {}
        if (!article)
          return {
            error:
              'No readable article found. Try a page with a longer body of text after it finishes loading.',
          }
        if (tabs.privateMode || !shelf) return { article }
        let saved: Awaited<ReturnType<Shelf['open']>> | undefined
        try {
          const existing = await shelf.find(article.url)
          if (!same()) return {}
          if (existing) saved = await shelf.open(existing.id)
        } catch {
          return same()
            ? { article, error: 'Offline storage is unavailable. You can still read this page.' }
            : {}
        }
        if (!same()) return {}
        const changed = saved && !sameArticle(saved.article, article)
        reader = { token: randomUUID(), article, bookId: saved?.book.id, changed }
        return {
          article,
          reader: reader.token,
          book: saved?.book,
          changed,
          highlights: changed ? undefined : saved?.highlights,
        }
      }
      if (tabs.privateMode || !shelf)
        return { error: 'Offline reading requires a regular Space and Windows protection.' }
      const source = reader
      if (
        request.type === 'save' &&
        panel === 'reader' &&
        source &&
        source.token === request.reader &&
        !source.bookId
      ) {
        if (!Number.isFinite(request.progress) || request.progress < 0 || request.progress > 1) return {}
        const book = await shelf.save(source.article, request.progress, same)
        if (!same()) return {}
        source.bookId = book.id
        return { book }
      }
      if (request.type === 'copyQuote') {
        if (!source?.bookId || source.changed || source.token !== request.reader)
          return { error: 'Reopen the saved article.' }
        const saved = await shelf.open(source.bookId)
        if (!same()) return {}
        const mark = saved.highlights?.find((item) => item.id === request.id)
        if (!mark || !sameArticle(saved.article, source.article))
          return { error: 'This highlight is no longer available.' }
        const { title, author, url } = saved.article
        const citation = [author, title].filter(Boolean).join(', ').replace(/\s+/gu, ' ')
        const quote = highlightQuote(saved.article, mark)
        try {
          await clipboard.writeText('“' + quote + '”\n' + citation + '\n' + url)
          if (same()) message('Quote and source copied.')
          return {}
        } catch {
          return { error: 'Could not copy the quote. Please try again.' }
        }
      }
      if (request.type === 'annotate') {
        if (!source || request.reader !== source.token || source.changed)
          return { error: 'Reopen the saved article to edit its highlights.' }
        const result = await shelf.annotate(
          source.article,
          source.bookId,
          request.progress,
          request.change,
          same,
        )
        if (!same()) return {}
        if (result.book) source.bookId = result.book.id
        return result
      }
      if (
        request.type === 'position' &&
        source?.bookId &&
        source.token === request.reader &&
        !source.changed &&
        request.id === source.bookId
      ) {
        shelf.position(source.bookId, request.progress)
        return {}
      }
      if (request.type === 'open') {
        const result = await shelf.open(request.id)
        if (!same()) return {}
        reader = { token: randomUUID(), article: result.article, bookId: result.book.id }
        return { ...result, reader: reader.token }
      }
      if (panel !== 'readingList') return {}
      if (request.type === 'highlights' && !source) {
        const search = ++highlightSearch
        return await shelf.search(request, () => same() && highlightSearch === search)
      }
      if (request.type === 'remove' && !source) {
        await shelf.remove(request.id, same)
        if (!same()) return {}
      }
      if (request.type === 'list' || (request.type === 'remove' && !source)) {
        const result = await shelf.list()
        return same() ? result : {}
      }
      return {}
    } catch {
      return {
        error: 'Could not access this offline article. Check your Windows profile and available disk space.',
      }
    }
  })
  ipcMain.handle('vault', async (event, cmd: VaultCommand) => {
    if (!trusted(event) || tabs.privateMode || panel !== 'vault' || !win.isFocused())
      return { error: 'Focus the vault to continue.' }
    const result = await vault.run(cmd, (entry) => tabs.fill(entry))
    if (result.filled) changePanel(null)
    return result
  })

  async function clearData() {
    if (pendingCount()) {
      message('Wait for your downloads to finish first.')
      return
    }
    const answer = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Clear browsing data',
      message: 'Close tabs in every Space and clear site data?',
      detail:
        'Clears cookies, cache, site storage, startup tabs and all Spaces’ browsing history. Resets history to session only. You will be signed out of websites. Named sessions, bookmarks, offline articles, saved passwords and downloaded files will stay on this device.',
      buttons: ['Cancel', 'Clear data'],
      defaultId: 0,
      cancelId: 0,
    })
    if (answer.response !== 1 || win.isDestroyed() || closing) return
    if (pendingCount()) return message('Wait for your downloads to finish first.')
    changePanel(null)
    endPrivate()
    const historyCleared = history.clearAll()
    for (const space of catalog.spaces) switcher.remove(space.id)
    tabs.reset()
    restorePaused = false
    sessions.forget()
    regular.blocker.resetCounts()
    void regular.downloads.action('clear')
    update()
    try {
      await Promise.all([web.clearData(), web.clearAuthCache()])
      message(
        !historyCleared ? 'Could not remove all saved history files.' : restoreError || 'Site data cleared.',
      )
    } catch {
      message('Could not clear all site data.')
    }
  }

  async function copyLink() {
    const result = !tabs.active.home && !tabs.active.error && cleanLink(tabs.active.url)
    if (!result) return
    const page = tabs.active
    try {
      await clipboard.writeText(result.url)
    } catch {
      if (tabs.active === page) message('Could not access the clipboard.')
      return
    }
    if (tabs.active !== page) return
    message(
      result.removed
        ? 'Copied link without ' +
            result.removed +
            ' tracking ' +
            (result.removed === 1 ? 'parameter' : 'parameters') +
            '.'
        : 'Link copied.',
    )
  }
  function addressMenu() {
    if (!win.isFocused() || panel) return
    chrome.focus()
    const page = tabs.active
    const samePage = () => !closing && tabs.active === page && !panel && chrome.isFocused()
    Menu.buildFromTemplate([
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      {
        label: 'Paste and open web address',
        click: async () => {
          if (!samePage()) return
          const value = await clipboard.readText().catch(() => null)
          if (!samePage()) return
          if (value === null) return message('Could not access the clipboard.')
          const url = siteURL(value)
          if (url) {
            command({ type: 'navigate', value: url.href })
            tabs.focus()
          } else message('Copy a web address first. Use Paste to review a search.')
        },
      },
      { role: 'selectAll' },
      { type: 'separator' },
      {
        label: 'Copy clean link',
        enabled: !page.home && !page.error,
        click: () => {
          if (samePage()) copyLink()
        },
      },
    ]).popup({ window: win })
  }

  function showAddress() {
    fullscreen.exit({ focus: false })
    if (panel) changePanel(null)
    chrome.focus()
    signal({ type: 'location', tab: tabs.active.id })
  }

  function command(cmd: Command) {
    if (closing) return
    if (cmd.type === 'recover') {
      if (!win.isFocused() || (panel && panel !== 'find')) return
      const page = tabs.get(cmd.tab)
      if (!page || (page !== tabs.active && !tabs.visibleSplit?.ids.includes(page.id))) return
      const request = recovery.resolve(page, cmd.id, cmd.action)
      if (!request) return
      if (panel) changePanel(null, false)
      if (page !== tabs.active) tabs.select(page.id)
      switch (request.action) {
        case 'retry':
          return tabs.reload()
        case 'stop':
          return tabs.contents?.stop()
        case 'back':
          return tabs.move(-1)
        case 'edit':
          return showAddress()
        case 'offline':
          return changePanel('reader', true, { copy: request.copy })
      }
    }
    if (cmd.type === 'switchTab') {
      if (panel === 'switcher' && win.isFocused()) switcher.action(cmd.id, cmd.action)
      return
    }
    const { prefs, blocker, downloads } = current()
    if (
      fullscreen.snapshot &&
      [
        'new',
        'branch',
        'toggleSplit',
        'unsplit',
        'verticalTabs',
        'compactTabs',
        'filterTabs',
        'toggleBookmarkBar',
        'showBookmarks',
        'focusBar',
        'nextPane',
        'private',
        'endPrivate',
        'chooseSpace',
      ].includes(cmd.type)
    )
      fullscreen.exit({ focus: false })
    switch (cmd.type) {
      case 'fullscreen':
        if (panel && panel !== 'menu' && panel !== 'commands' && panel !== 'overflow') return
        if (panel) changePanel(null)
        suggestions = undefined
        previewWidth = undefined
        if (tabs.active.error) return message('Open a page or a new tab to enter full screen.')
        return fullscreen.toggle()
      case 'exitFullscreen':
        return fullscreen.exit()
      case 'fullscreenControls':
        if (fullscreen.snapshot) showAddress()
        return
      case 'fullscreenHover':
        return fullscreen.hover(cmd.inside)
      case 'addressMenu':
        return addressMenu()
      case 'copyLink':
        if (panel === 'commands' || panel === 'overflow') changePanel(null)
        if (!panel) copyLink()
        return
      case 'private':
        return openPrivate()
      case 'endPrivate':
        return endPrivate()
      case 'chooseSpace':
        return switchSpace(cmd.space)
      case 'editSpace': {
        if (panel !== 'spaces') return
        const name = spaceName(cmd.name)
        if (!name || !isTheme(cmd.theme, catalog.customThemes) || !spaceIcons.includes(cmd.icon))
          return message('Choose a valid name, icon and theme.')
        if (
          name.toLowerCase() === 'private' ||
          catalog.spaces.some(
            (space) => space.id !== cmd.id && space.name.toLowerCase() === name.toLowerCase(),
          )
        )
          return message('That Space name is already in use.')
        const meta: SpaceMeta = { id: cmd.id ?? randomUUID(), name, theme: cmd.theme, icon: cmd.icon }
        if (cmd.id !== undefined) {
          const existing = catalog.spaces.find((space) => space.id === cmd.id)
          if (!existing) return
          const spaces = catalog.spaces.map((item) => (item === existing ? { ...existing, ...meta } : item))
          if (!saveCatalog({ ...catalog, spaces })) return
          Object.assign(existing, meta)
        } else {
          const spaces = [...catalog.spaces, meta]
          if (!saveCatalog({ ...catalog, spaces, current: meta.id })) return
          catalog.spaces = spaces
          catalog.current = meta.id
          tabs.chooseSpace(meta.id, meta)
        }
        changePanel(null)
        return
      }
      case 'removeSpace': {
        if (panel !== 'spaces') return
        const index = catalog.spaces.findIndex((space) => space.id === cmd.space)
        if (index < 1) return
        if (!history.drop(cmd.space))
          return message('Could not remove this Space’s history. The Space was kept.')
        catalog.spaces.splice(index, 1)
        if (catalog.current === cmd.space) catalog.current = catalog.spaces[0].id
        switcher.remove(cmd.space)
        tabs.removeSpace(cmd.space)
        if (saveCatalog() && !wallpapers.drop(cmd.space))
          message('Space removed. Could not delete its saved background.')
        changePanel(null)
        return
      }
      case 'suggest': {
        if (fullscreen.snapshot || cmd.id !== tabs.active.id || panel || !Number.isFinite(cmd.height)) return
        suggestions =
          cmd.height > 0 ? { id: cmd.id, height: Math.min(600, Math.ceil(cmd.height)) } : undefined
        layout()
        return
      }
      case 'jumpTab': {
        if (panel && panel !== 'commands') return
        const destination = tabs.jumpTab(cmd.id)
        if (destination) {
          catalog.current = destination
          saveCatalog()
          changePanel(null)
        }
        return
      }
      case 'transfer': {
        const target = catalog.spaces.find((space) => space.id === cmd.space)
        if (tabs.privateMode || !target || target.id === tabs.space.id || !tabs.get(cmd.id)) return
        tabs.transfer(cmd.id, cmd.space)
        changePanel(null)
        message('Tab moved to ' + target.name)
        return
      }
      case 'restoreTabs':
        if (panel !== 'spaces' || typeof cmd.enabled !== 'boolean' || (cmd.enabled && !protector)) return
        if (cmd.enabled === catalog.restore) return
        catalog.restore = cmd.enabled
        if (!saveCatalog() && cmd.enabled) {
          catalog.restore = false
          return update()
        }
        restorePaused = false
        if (cmd.enabled) restoreError = ''
        else sessions.forget()
        update()
        return
      case 'position': {
        const page = tabs.get(cmd.id)
        if (page && panel === 'tabs') page.position = validPosition(cmd)
        update()
        return
      }
      case 'resetPositions':
        if (panel === 'tabs') for (const page of tabs.pages) page.position = undefined
        update()
        return
      case 'minimize':
        win.minimize()
        return
      case 'maximize':
        win.isMaximized() ? win.unmaximize() : win.maximize()
        return
      case 'quit':
        win.close()
        return
      case 'focusPage':
        if (
          cmd.id !== undefined &&
          (cmd.id !== tabs.active.id || panel || !win.isFocused() || suggestions || switcher.pending)
        )
          return
        tabs.focus()
        return
      case 'browser':
        return browserAction(cmd.action)
      case 'panel':
        if (switcher.pending) switcher.reset()
        if (cmd.panel === null || panels.includes(cmd.panel)) changePanel(cmd.panel)
        if (cmd.panel === 'engines' && enginePanel && cmd.resumeSearch === tabs.active.id)
          enginePanel.resumeSearch = cmd.resumeSearch
        return
      case 'siteRule': {
        if (panel !== 'blocker' || typeof cmd.host !== 'string' || typeof cmd.allow !== 'boolean') return
        if (cmd.allow && activeSite() !== cmd.host) return
        const result = applySiteChange({ type: 'set', key: 'allow', host: cmd.host, value: cmd.allow })
        if (result.error) message(result.error)
        return
      }
      case 'tabLayout':
        if (cmd.space !== tabs.space.id || !cmd.value) return
        previewWidth = undefined
        prefs.tabLayout = readTabLayout(cmd.value)
        save()
        return
      case 'railWidth': {
        if (
          cmd.space !== tabs.space.id ||
          !prefs.tabLayout.vertical ||
          prefs.tabLayout.compact ||
          (panel && panel !== 'find')
        )
          return
        if (cmd.width === null) {
          previewWidth = undefined
          return update()
        }
        if (!Number.isFinite(cmd.width)) return
        const next = readTabLayout({ ...prefs.tabLayout, width: cmd.width })
        if (!cmd.commit) {
          previewWidth = { space: cmd.space, width: next.width }
          return update()
        }
        previewWidth = undefined
        prefs.tabLayout = next
        save()
        return
      }
      case 'verticalTabs':
      case 'compactTabs': {
        if (cmd.type === 'compactTabs' && !prefs.tabLayout.vertical) return
        if (panel === 'commands' || panel === 'overflow' || panel === 'menu') changePanel(null)
        const key = cmd.type === 'verticalTabs' ? 'vertical' : 'compact'
        previewWidth = undefined
        prefs.tabLayout = { ...prefs.tabLayout, [key]: !prefs.tabLayout[key] }
        save()
        return
      }
      case 'filterTabs':
        if (!prefs.tabLayout.vertical) changePanel('groups')
        else if (panel) changePanel(null, false)
        if (prefs.tabLayout.vertical && prefs.tabLayout.compact) {
          prefs.tabLayout = { ...prefs.tabLayout, compact: false }
          save()
        }
        chrome.focus()
        signal({ type: 'filterTabs' })
        return
      case 'readerSettings': {
        const settings = readerSettings(cmd.value)
        if (settings && (panel === 'reader' || panel === 'readingList')) {
          prefs.reader = settings
          save()
        }
        return
      }
      case 'pref': {
        const { key, value } = cmd
        if (key === 'switchMode') {
          if (value !== readSwitchMode(value) || value === prefs.switchMode) return
          if (!tabs.privateMode) {
            try {
              writeAtomic(prefsPath, JSON.stringify({ ...prefs, switchMode: value }, null, 2))
            } catch {
              message('Could not save your tab switching setting.')
              return update()
            }
          }
          prefs.switchMode = value
          return update()
        }
        if (key === 'webIcons' && typeof value === 'boolean') {
          if (value === prefs.webIcons) return
          if (!tabs.privateMode) {
            try {
              writeAtomic(prefsPath, JSON.stringify({ ...prefs, webIcons: value }, null, 2))
            } catch {
              message('Could not save your website icon setting.')
              return update()
            }
          }
          prefs.webIcons = value
          current().sites.icons.refresh()
          return update()
        }
        if (key === 'adBlock' && typeof value === 'boolean') {
          prefs.adBlock = value
          blocker.refresh()
        } else if (key === 'engine') {
          const provider = engineFor(value, prefs.customEngines)
          if (provider) {
            const result = applyEngines({ type: 'default', id: provider.id })
            if (result.error) message(result.error)
          }
          return
        } else if (
          (key === 'clock' || key === 'links' || key === 'glow' || key === 'favoriteShortcuts') &&
          typeof value === 'boolean'
        )
          prefs[key] = value
        save()
        return
      }
      case 'shortcut':
        if (
          !Number.isInteger(cmd.index) ||
          cmd.index < 0 ||
          cmd.index > prefs.shortcuts.length ||
          cmd.index > 6
        )
          return
        if (!cmd.link) prefs.shortcuts.splice(cmd.index, 1)
        else if (isLink(cmd.link)) prefs.shortcuts[cmd.index] = cmd.link
        save()
        changePanel(null)
        return
      case 'showTrail':
        if (cmd.tab !== tabs.active.id || !['back', 'forward', 'all'].includes(cmd.direction)) return
        return changePanel('trail', true, undefined, undefined, cmd.direction)
      case 'showBookmarks':
        if (cmd.view !== 'all' && cmd.view !== 'favorites') return
        barView = cmd.view
        return changePanel('bar')
      case 'toggleBookmarkBar':
        reportBar(setBarMode(prefs.bookmarkBar === 'always' ? 'off' : 'always'))
        return
      case 'favoritePage':
        if (panel === 'commands') changePanel(null)
        reportBar(favoritePage())
        return
      case 'focusBar':
        if (!barVisible() || panel === 'bar') {
          barView = 'all'
          return changePanel('bar')
        }
        chrome.focus()
        signal({ type: 'focusBar' })
        return
      case 'bookmark': {
        const { url, title, home } = tabs.active
        if (!webURL(url) || home) return changePanel('bookmarks')
        const result = current().manager.toggle(url, title)
        if (result.error || result.message) message(result.error || result.message!)
        return
      }
      case 'closedTab': {
        if (
          panel !== 'history' ||
          tabs.privateMode ||
          cmd.space !== tabs.space.id ||
          !tabs.closed.some((row) => row.id === cmd.id)
        )
          return
        if (cmd.action === 'forget') tabs.takeClosed(cmd.id, false)
        if (cmd.action === 'restore') {
          changePanel(null, false)
          tabs.takeClosed(cmd.id, true)
        }
        return
      }
      case 'clearData':
        if (panel === 'menu' && !tabs.privateMode) void clearData()
        return
      case 'download':
        if (panel === 'downloads' && win.isFocused()) void downloads.action(cmd.action, cmd.id)
        return
      case 'find':
        if (panel === 'find' && typeof cmd.value === 'string' && cmd.value.length <= 4096) {
          tabs.find(cmd.value, cmd.next, cmd.matchCase === true)
          update()
        }
        return
      case 'stepRatio': {
        // Repeated keys can arrive faster than the renderer receives new geometry.
        const pair = tabs.visibleSplit
        if (pair && (cmd.step === 1 || cmd.step === -1)) tabs.resize(pair.ratio + cmd.step * 0.05)
        return
      }
      case 'ratio':
        tabs.resize(cmd.value)
        return
      case 'pin':
        tabs.togglePin(cmd.id)
        return
      case 'mute':
        if (panel === 'overflow') changePanel(null)
        tabs.toggleMute(cmd.id)
        return
      case 'reorder':
        tabs.reorder(cmd.from, cmd.to)
        return
      case 'pane': {
        if (panel && panel !== 'find') return
        const url =
          cmd.value === undefined ? undefined : navigateTo(cmd.value, prefs.engine, prefs.customEngines)
        if (url === null) return message('Enter an HTTP or HTTPS address, or a search phrase.')
        tabs.pane(cmd.id, url)
        return
      }
      case 'close':
        if (panel === 'tabs' || panel === 'groups') {
          tabs.close(cmd.id)
          chrome.focus()
          return
        }
        break
      case 'zoom':
        tabs.zoom(cmd.id)
        return
    }
    if (cmd.type === 'toggleSplit' && !tabs.visibleSplit) {
      changePanel(panel === 'split' ? null : 'split')
      return
    }
    if (panel) changePanel(null)
    switch (cmd.type) {
      case 'manageGroup':
        if (tabs.tabGroups.some((g) => g.id === cmd.id)) changePanel('groups', true, { edit: cmd.id })
        return
      case 'tabMenu':
        tabs.tabMenu(
          cmd.id,
          (tab) => {
            if (tabs.get(tab) && !tabs.get(tab)?.pinned) changePanel('groups', true, { tab })
          },
          (tab) => changePanel('memory', true, tab),
          (anchor, mode) => {
            if (tabs.get(anchor)) changePanel('cleanup', true, { anchor, mode })
          },
        )
        return
      case 'duplicate':
        tabs.duplicate(cmd.id)
        return
      case 'branch':
        if (!tabs.get(cmd.id)) return
        tabs.add('', true, cmd.id)
        chrome.focus()
        signal({ type: 'location', tab: tabs.active.id })
        return
      case 'split': {
        const url =
          cmd.value === undefined ? undefined : navigateTo(cmd.value, prefs.engine, prefs.customEngines)
        if (url === null) return message('Enter an HTTP or HTTPS address, or a search phrase.')
        tabs.pair(cmd.id, url)
        return
      }
      case 'toggleSplit':
      case 'unsplit':
        tabs.unpair()
        return
      case 'nextPane': {
        const other = tabs.visibleSplit?.ids.find((id) => id !== tabs.active.id)
        if (other) tabs.select(other)
        return
      }
      case 'swap':
        tabs.swap()
        return
      case 'new':
        tabs.add()
        chrome.focus()
        signal({ type: 'location', tab: tabs.active.id })
        return
      case 'previousTab':
        if (switcher.previous !== undefined) tabs.select(switcher.previous)
        else message('No previously used tab in this Space.')
        return
      case 'select':
        tabs.select(cmd.id)
        return
      case 'close':
        tabs.close(cmd.id)
        return
      case 'reopen':
        tabs.reopen()
        return
      case 'reload':
        tabs.reload()
        return
      case 'back':
        tabs.move(-1)
        return
      case 'forward':
        tabs.move(1)
        return
      case 'home':
        tabs.home()
        return
      case 'navigate': {
        const url = navigateTo(cmd.value, prefs.engine, prefs.customEngines)
        if (!url) {
          message('Enter an HTTP or HTTPS address, or a search phrase.')
          return
        }
        if (cmd.target === 'new') tabs.add(url, true, tabs.active.id)
        else if (cmd.target === 'split') tabs.pair(undefined, url)
        else tabs.navigate(url)
      }
    }
  }

  function shortcut(event: Electron.Event, input: Input) {
    // The local editor handles its own keyboard, including recording a
    // reserved shortcut such as Ctrl+W without closing the user's tab.
    if (!ready || closing || panel === 'hotkeys') return
    const source = switcher.pending ? switchSource : undefined
    if (switcher.input(input)) {
      // Cancelling a native keyDown also drops subsequent keyUp events
      // in Chromium. During a hold the local shell cancels those keys in
      // its DOM instead, so that Ctrl release always reaches us.
      if (!switcher.cycling || !chrome.isFocused()) event.preventDefault()
      if (source === tabs.active.id && !switcher.pending && !panel && win.isFocused()) tabs.focus()
      return
    }
    if (input.type !== 'keyDown' || input.isComposing) return
    const tool = matchTool(input, current().prefs.hotkeys, panel)
    if (tool) {
      event.preventDefault()
      if (input.isAutoRepeat) return
      if (peek && targetsSource(tool)) return peek.message('Keep this tab to use more page tools.')
      return command(toolCommand(tool, panel, tabs.active.id))
    }
    const key = input.key.toLowerCase()
    const control = input.control || input.meta
    let cmd: Command | undefined
    if (peek) {
      const action = peekShortcut(key, control, input.alt, input.shift)
      if (action) {
        event.preventDefault()
        if (input.isAutoRepeat) return
        if (action === 'address' || action === 'controls') {
          if (action === 'controls' && chrome.isFocused()) return peek.focus()
          peek.focusControls()
          signal({ type: action === 'address' ? 'peekAddress' : 'peekControls' })
        } else void previewAction(action)
        return
      }
      if (control && !input.alt && ['=', '+', '-', '0'].includes(key)) {
        event.preventDefault()
        return peek.zoom(key === '0' ? 0 : key === '-' ? -1 : 1)
      }
      // Never send page-specific shortcuts to the obscured source document.
      if (
        (control && !input.alt && (!input.shift ? ['d', 'f', 'g'] : ['d', 'b']).includes(key)) ||
        key === 'f11' ||
        key === 'f3'
      ) {
        event.preventDefault()
        if (!input.isAutoRepeat) peek.message('Keep this tab to use more page tools.')
        return
      }
    }
    if (key === 'p' && input.alt && !control && !input.shift && (!panel || panel === 'find')) {
      event.preventDefault()
      if (!input.isAutoRepeat && !chrome.isFocused()) tabs.previewTarget()
      return
    }
    if (
      (key === 'f11' && !control && !input.alt && !input.shift) ||
      (key === 'escape' && fullscreen.snapshot)
    ) {
      event.preventDefault()
      if (!input.isAutoRepeat) command({ type: key === 'escape' ? 'exitFullscreen' : 'fullscreen' })
      return
    }
    if (input.shift && control && !input.alt && (key === 'b' || key === 'd')) {
      event.preventDefault()
      if (!input.isAutoRepeat) command({ type: key === 'b' ? 'toggleBookmarkBar' : 'favoritePage' })
      return
    }
    if (input.shift && input.alt && !control && key === 'b') {
      event.preventDefault()
      if (!input.isAutoRepeat) command({ type: 'focusBar' })
      return
    }
    if (panel === 'across' && (key === 'escape' || (control && key === 'f'))) return
    if (panel === 'find' && control && key === 'f' && !input.alt) {
      event.preventDefault()
      chrome.focus()
      signal({ type: 'focusFind' })
      return
    }
    if (
      !input.alt &&
      // While Find is open, Ctrl+Shift+G always navigates to the previous match.
      ((key === 'f3' && !control) || (key === 'g' && control && (!input.shift || panel === 'find'))) &&
      (!panel || panel === 'find')
    ) {
      event.preventDefault()
      if (!panel) changePanel('find')
      else {
        const { query, matchCase } = tabs.findOptions
        if (query) tabs.find(query, !input.shift, matchCase)
        else {
          chrome.focus()
          signal({ type: 'focusFind' })
        }
      }
      return
    }
    if (
      (panel === 'reader' || panel === 'readingList') &&
      (key === 'escape' ||
        (control && (['f', '=', '+', '-', '0'].includes(key) || (input.shift && key === 'h'))))
    )
      return
    if (
      (panel === 'bookmarks' ||
        panel === 'groups' ||
        panel === 'history' ||
        panel === 'cleanup' ||
        panel === 'hidden') &&
      (key === 'escape' || (control && ['f', 'z'].includes(key)))
    )
      return
    if (
      panel === 'capture' &&
      (key === 'escape' || (control && ['s', 'c', 'z', '=', '+', '-', '0'].includes(key)))
    )
      return
    if (panel === 'print' && (key === 'escape' || (control && ['=', '+', '-', '0'].includes(key)))) return
    if ((panel === 'themes' || panel === 'wallpaper') && key === 'escape') return
    if (
      (panel === 'downloads' ||
        panel === 'memory' ||
        panel === 'sites' ||
        panel === 'saved' ||
        panel === 'media' ||
        panel === 'bar' ||
        panel === 'trail' ||
        panel === 'toolbar' ||
        panel === 'engines') &&
      (key === 'escape' || (control && key === 'f'))
    )
      return
    if (control && !input.alt) {
      if (key === 'l' && !input.shift) {
        event.preventDefault()
        return showAddress()
      }
      if (input.shift && key === 'c' && !panel) cmd = { type: 'copyLink' }
      if (input.shift && key === 'n') cmd = { type: 'private' }
      if (input.shift && key === 'm') cmd = { type: 'mute', id: tabs.active.id }
      if (input.shift && (key === 'pageup' || key === 'pagedown')) {
        const neighbor = tabs.pages[tabs.pages.indexOf(tabs.active) + (key === 'pageup' ? -1 : 1)]
        if (neighbor) cmd = { type: 'reorder', from: tabs.active.id, to: neighbor.id }
      }
      if (key === 't') cmd = { type: input.shift ? 'reopen' : 'new' }
      if (key === 'w') cmd = { type: 'close', id: tabs.active.id }
      if (key === 'r') cmd = { type: 'reload' }
      if (key === 'd') cmd = { type: 'bookmark' }
      if (!input.shift && (key === 'k' || key === 'f')) {
        const name = key === 'k' ? 'commands' : 'find'
        cmd = { type: 'panel', panel: panel === name ? null : name }
      }
      if (['=', '+', '-', '0'].includes(key))
        cmd = { type: 'zoom', id: key === '0' ? 0 : key === '-' ? -1 : 1 }
      const count = tabs.pages.length
      if (key === 'tab' || (!input.shift && (key === 'pageup' || key === 'pagedown'))) {
        const reverse = key === 'pageup' || input.shift
        const mode = current().prefs.switchMode
        if (
          key === 'tab' &&
          input.control &&
          !input.meta &&
          !panel &&
          !fullscreen.snapshot &&
          mode !== 'instant'
        ) {
          if (count < 2) return event.preventDefault()
          if (!chrome.isFocused()) {
            event.preventDefault()
            chrome.focus()
            if (!chrome.isFocused()) return
            // Transfer just this reserved chord to the local shell so
            // the page sees neither Tab nor any subsequent cycling keys.
            chrome.sendInputEvent({
              type: 'keyDown',
              keyCode: 'Tab',
              modifiers: reverse ? ['control', 'shift'] : ['control'],
            })
            switchSource = tabs.active.id
            return
          }
          switchSource = undefined
          return switcher.cycle(mode, reverse)
        }
        const index = (tabs.pages.indexOf(tabs.active) + (reverse ? -1 : 1) + count) % count
        cmd = { type: 'select', id: tabs.pages[index].id }
      }
      if (/^[1-9]$/.test(key) && (key === '9' || +key <= count))
        cmd = { type: 'select', id: tabs.pages[key === '9' ? count - 1 : +key - 1].id }
    }
    if (input.alt && !control && !input.shift && key === 'f' && !input.isAutoRepeat)
      cmd = { type: 'panel', panel: panel === 'menu' ? null : 'menu' }
    if (input.alt && key === 'arrowleft') cmd = { type: 'back' }
    if (input.alt && key === 'arrowright') cmd = { type: 'forward' }
    if (control && input.alt && ['arrowleft', 'arrowright'].includes(key)) {
      const index = catalog.spaces.findIndex((space) => space.id === catalog.current)
      const count = catalog.spaces.length
      cmd = {
        type: 'chooseSpace',
        space: catalog.spaces[(index + count + (key === 'arrowleft' ? -1 : 1)) % count].id,
      }
    }
    if (
      key === 'escape' &&
      !panel &&
      !suggestions &&
      !chrome.isFocused() &&
      tabs.contents?.isLoadingMainFrame() &&
      !tabs.active.home
    )
      cmd = { type: 'reload' }
    if (key === 'f6' && tabs.visibleSplit) cmd = { type: 'nextPane' }
    if (key === 'f5') cmd = { type: 'reload' }
    if (key === 'escape' && panel) cmd = { type: 'panel', panel: null }
    if (cmd) {
      event.preventDefault()
      command(cmd)
    }
  }

  function pendingCount() {
    return regular.downloads.activeCount + (temporary?.downloads.activeCount ?? 0)
  }

  function createDownloads() {
    let count = 0
    let refresh: ReturnType<typeof setTimeout> | undefined
    const visible = (): boolean => ready && !win.isDestroyed() && current().downloads === manager
    const manager: DownloadManager = new DownloadManager({
      changed() {
        const previous = count
        count = manager.activeCount
        if (!visible()) return
        // Avoid re-laying out native pages or scheduling session writes for every progress event.
        if (count !== previous) {
          clearTimeout(refresh)
          refresh = undefined
          sendState()
        } else if (panel === 'downloads' && !refresh) {
          refresh = setTimeout(() => {
            refresh = undefined
            if (visible() && panel === 'downloads') sendState()
          }, 100)
        }
      },
      message(text) {
        if (visible() && panel === 'downloads') message(text)
      },
      reveal(path) {
        if (visible() && panel === 'downloads' && win.isFocused()) shell.showItemInFolder(path)
      },
    })
    return manager
  }
  function watchDownloads(partition: Electron.Session, downloads: DownloadManager) {
    partition.on('will-download', (event, item, source) => {
      if (peek && source === peek.contents) {
        event.preventDefault()
        peek.message('Downloads are unavailable in preview.')
        return
      }
      if (
        !ready ||
        closing ||
        confirmingQuit ||
        !win.isFocused() ||
        source !== tabs.contents ||
        current().downloads !== downloads ||
        panel ||
        tabs.active.home ||
        !webURL(item.getURL())
      ) {
        event.preventDefault()
        return
      }
      if (pendingCount() >= 4) {
        event.preventDefault()
        return message('Four downloads are already active. Finish or cancel one before downloading again.')
      }
      // With no save path supplied, Electron asks the user where to save each file.
      item.setSaveDialogOptions({ title: 'Save download', properties: ['showOverwriteConfirmation'] })
      tabs.trackDownload(item)
      downloads.start(item)
    })
  }
  const updateTimer = installed ? setInterval(() => void checkInBackground(), 15000) : undefined
  watchDownloads(web, regular.downloads)
  tabs.init(catalog, restored)
  restored = []
  await win.loadURL(shellURL)
  ready = true
  onExternalLink = (url) => {
    if (!ready || closing || confirmingQuit) return
    if (fullscreen.snapshot) fullscreen.exit({ focus: false })
    if (switcher.pending) switcher.reset()
    suggestions = undefined
    if (panel) changePanel(null, false)
    if (tabs.privateMode) switchSpace(catalog.current)
    tabs.add(url)
    tabs.focus()
  }
  const initial = pendingLinks.shift()
  if (initial && tabs.pages.length === 1 && tabs.active.home && !tabs.active.pinned) tabs.navigate(initial)
  else if (initial) onExternalLink(initial)
  for (const url of pendingLinks.splice(0)) onExternalLink(url)
  update()
  win.show()
  if (restorePaused) message('Tab restore is paused. Open Spaces for details.')
}

const link = externalLink(process.argv)
if (!app.requestSingleInstanceLock({ link })) app.quit()
else {
  if (link) pendingLinks.push(link)
  app.on('second-instance', (_event, argv, _directory, data) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win?.isMinimized()) win.restore()
    win?.focus()
    const value =
      data && typeof data === 'object' && 'link' in data
        ? externalLink(['Elysium.exe', '--', data.link])
        : externalLink(argv)
    if (!value) return
    if (onExternalLink) onExternalLink(value)
    else if (pendingLinks.length < 32) pendingLinks.push(value)
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start)
}
