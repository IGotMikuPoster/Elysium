import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  type DownloadItem,
  type Input,
} from 'electron'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Tabs } from './tabs.ts'
import { AdBlocker } from './blocker.ts'
import { Vault } from './vault.ts'
import { isLink, loadPrefs, writeAtomic } from './store.ts'
import {
  engines,
  navigateTo,
  themes,
  webURL,
  type Command,
  type State,
  type Signal,
  type Panel,
  type Download,
  type VaultCommand,
} from './shared.ts'

app.setName('Elysium')
app.enableSandbox()
app.setAppUserModelId('io.github.igotmikuposter.elysium')
protocol.registerSchemesAsPrivileged([{ scheme: 'elysium', privileges: { standard: true, secure: true } }])
const shellURL = 'elysium://shell/index.html'
const files = new Map([
  ['/index.html', 'text/html'],
  ['/ui.js', 'text/javascript'],
  ['/ui.css', 'text/css'],
  ['/manrope.woff2', 'font/woff2'],
  ['/mark.svg', 'image/svg+xml'],
])
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"
const panels: Panel[] = [
  'menu',
  'commands',
  'blocker',
  'split',
  'bookmarks',
  'history',
  'themes',
  'vault',
  'shortcut',
  'downloads',
  'tabs',
  'find',
]

async function start() {
  Menu.setApplicationMenu(null)
  const local = session.fromPartition('shell')
  const web = session.fromPartition('persist:sites')
  for (const partition of [local, web]) {
    partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    partition.setPermissionCheckHandler(() => false)
    partition.setDevicePermissionHandler(() => false)
  }
  local.protocol.handle('elysium', async (request) => {
    const url = new URL(request.url)
    const type = files.get(url.pathname)
    if (url.host !== 'shell' || !type) return new Response(null, { status: 404 })
    return new Response(await readFile(join(__dirname, url.pathname.slice(1))), {
      headers: { 'Content-Type': type, 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' },
    })
  })

  const dir = app.getPath('userData')
  const prefsPath = join(dir, 'preferences.json')
  const prefs = loadPrefs(prefsPath)
  const available =
    process.platform === 'win32' && (await safeStorage.isAsyncEncryptionAvailable().catch(() => false))
  const vault = new Vault(
    join(dir, 'logins.vault'),
    available
      ? {
          protect: (value) => safeStorage.encryptStringAsync(value),
          unprotect: async (data) => (await safeStorage.decryptStringAsync(data)).result,
        }
      : null,
    update,
  )
  let panel: Panel | null = null
  let ready = false
  let downloads: Download[] = []
  const pending = new Map<string, DownloadItem>()
  const win = new BrowserWindow({
    title: 'Elysium',
    width: 1376,
    height: 886,
    minWidth: 800,
    minHeight: 540,
    show: false,
    frame: false,
    backgroundColor: '#111019',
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
  const blocker = new AdBlocker(web, prefs, update)
  const tabs = new Tabs(win, web, blocker, update, shortcut, () => {
    if (panel === 'find') {
      tabs.find('')
      panel = null
    }
  })
  win.on('resize', layout)
  win.on('maximize', update)
  win.on('unmaximize', update)
  win.on('blur', () => vault.lock())
  powerMonitor.on('suspend', () => vault.lock())
  powerMonitor.on('lock-screen', () => vault.lock())
  win.on('close', () => {
    ready = false
    vault.lock()
    tabs.destroy()
  })
  chrome.on('will-navigate', (event) => event.preventDefault())
  chrome.on('will-attach-webview', (event) => event.preventDefault())
  chrome.setWindowOpenHandler(() => ({ action: 'deny' }))
  chrome.on('before-input-event', shortcut)
  chrome.on('render-process-gone', () => {
    vault.lock()
    win.close()
  })

  function state(): State {
    return {
      tabs: tabs.pages.map((page) => tabs.snapshot(page)),
      active: tabs.active.id,
      split: tabs.split,
      protection: blocker.snapshot(tabs.active.home ? undefined : tabs.contents, panel === 'blocker'),
      maximized: win.isMaximized(),
      prefs,
      panel,
      downloads,
      history: panel === 'history' || panel === 'commands' ? tabs.history : [],
      vault: vault.status,
      matches: tabs.matches,
    }
  }
  function layout() {
    if (!win.isDestroyed()) tabs.layout(panel !== null && panel !== 'find', panel === 'find')
  }
  function update() {
    if (!ready || win.isDestroyed()) return
    layout()
    chrome.send('state', state())
  }
  function signal(event: Signal) {
    if (!chrome.isDestroyed()) chrome.send('signal', event)
  }
  function message(text: string) {
    signal({ type: 'message', text })
  }
  function changePanel(next: Panel | null) {
    if (next === 'find' && (tabs.active.home || tabs.active.error)) return
    const previous = panel
    panel = next
    if (previous === 'vault' && next !== 'vault') vault.lock()
    if (previous === 'find' && next !== 'find') tabs.find('')
    if (next) chrome.focus()
    update()
    if (!next) tabs.focus()
  }
  function save() {
    try {
      writeAtomic(prefsPath, JSON.stringify(prefs, null, 2))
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
  ipcMain.handle('state', (event) => (trusted(event) ? state() : null))
  ipcMain.on('command', (event, cmd: Command) => {
    if (trusted(event) && cmd) command(cmd)
  })
  ipcMain.handle('vault', async (event, cmd: VaultCommand) => {
    if (!trusted(event) || panel !== 'vault' || !win.isFocused())
      return { error: 'Focus the vault to continue.' }
    const result = await vault.run(cmd, (entry) => tabs.fill(entry))
    if (result.filled) changePanel(null)
    return result
  })

  async function clearData() {
    if (pending.size) {
      message('Wait for your downloads to finish first.')
      return
    }
    const answer = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Clear browsing data',
      message: 'Close all tabs and clear site data?',
      detail:
        'Clears cookies, cache, site storage and session lists. You will be signed out of websites. Bookmarks, saved passwords, and files you downloaded will stay on this device.',
      buttons: ['Cancel', 'Clear data'],
      defaultId: 0,
      cancelId: 0,
    })
    if (answer.response !== 1 || win.isDestroyed()) return
    changePanel(null)
    tabs.reset()
    blocker.resetCounts()
    downloads = []
    update()
    try {
      await Promise.all([web.clearData(), web.clearAuthCache()])
      message('Site data cleared.')
    } catch {
      message('Could not clear all site data.')
    }
  }

  function command(cmd: Command) {
    switch (cmd.type) {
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
        tabs.focus()
        return
      case 'panel':
        if (cmd.panel === null || panels.includes(cmd.panel)) changePanel(cmd.panel)
        return
      case 'siteRule': {
        if (panel !== 'blocker' || typeof cmd.host !== 'string' || typeof cmd.allow !== 'boolean') return
        if (cmd.allow) {
          if (tabs.active.home || webURL(tabs.active.url)?.hostname !== cmd.host) return
          if (!prefs.allowedSites.includes(cmd.host)) prefs.allowedSites.push(cmd.host)
        } else prefs.allowedSites = prefs.allowedSites.filter((host) => host !== cmd.host)
        blocker.refresh()
        save()
        return
      }
      case 'pref': {
        const { key, value } = cmd
        if (key === 'adBlock' && typeof value === 'boolean') {
          prefs.adBlock = value
          blocker.refresh()
        } else if (key === 'engine' && typeof value === 'string' && Object.hasOwn(engines, value))
          prefs.engine = value as typeof prefs.engine
        else if (key === 'theme' && themes.includes(value as typeof prefs.theme))
          prefs.theme = value as typeof prefs.theme
        else if ((key === 'clock' || key === 'links' || key === 'glow') && typeof value === 'boolean')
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
      case 'bookmark': {
        const { url, title, home } = tabs.active
        if (!webURL(url) || home) return changePanel('bookmarks')
        const index = prefs.bookmarks.findIndex((item) => item.url === url)
        if (index < 0) prefs.bookmarks.unshift({ title: (title || url).slice(0, 256), url })
        else prefs.bookmarks.splice(index, 1)
        save()
        return
      }
      case 'unbookmark':
        prefs.bookmarks = prefs.bookmarks.filter((item) => item.url !== cmd.value)
        save()
        return
      case 'clearData':
        if (panel === 'menu') void clearData()
        return
      case 'clearHistory':
        tabs.clearHistory()
        blocker.resetCounts()
        update()
        return
      case 'clearDownloads':
        downloads = downloads.filter((item) => pending.has(item.id))
        update()
        return
      case 'cancelDownload':
        pending.get(cmd.value)?.cancel()
        return
      case 'find':
        if (panel === 'find') {
          tabs.find(cmd.value, cmd.next)
          update()
        }
        return
      case 'ratio':
        tabs.resize(cmd.value)
        return
      case 'pin':
        tabs.togglePin(cmd.id)
        return
      case 'mute':
        tabs.toggleMute(cmd.id)
        return
      case 'reorder':
        tabs.reorder(cmd.from, cmd.to)
        return
      case 'pane': {
        if (panel && panel !== 'find') return
        const url = cmd.value === undefined ? undefined : navigateTo(cmd.value, prefs.engine)
        if (url === null) return message('Enter an HTTP or HTTPS address, or a search phrase.')
        tabs.pane(cmd.id, url)
        return
      }
      case 'close':
        if (panel === 'tabs') {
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
      case 'tabMenu':
        tabs.tabMenu(cmd.id)
        return
      case 'duplicate':
        tabs.duplicate(cmd.id)
        return
      case 'branch':
        if (!tabs.get(cmd.id)) return
        tabs.add('', true, cmd.id)
        chrome.focus()
        signal({ type: 'location' })
        return
      case 'split': {
        const url = cmd.value === undefined ? undefined : navigateTo(cmd.value, prefs.engine)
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
        signal({ type: 'location' })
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
        const url = navigateTo(cmd.value, prefs.engine)
        if (!url) {
          message('Enter an HTTP or HTTPS address, or a search phrase.')
          return
        }
        tabs.navigate(url)
      }
    }
  }

  function shortcut(event: Electron.Event, input: Input) {
    if (input.type !== 'keyDown' || input.isComposing) return
    const key = input.key.toLowerCase()
    const control = input.control || input.meta
    let cmd: Command | undefined
    if (control && !input.alt) {
      const byKey: Record<string, Panel> = {
        k: 'commands',
        h: 'history',
        j: 'downloads',
        b: 'bookmarks',
        ' ': 'tabs',
        f: 'find',
        ',': 'themes',
      }
      if (key === 'l') {
        event.preventDefault()
        if (panel) changePanel(null)
        chrome.focus()
        signal({ type: 'location' })
        return
      }
      if (input.shift && key === 's') cmd = { type: 'toggleSplit' }
      if (input.shift && key === 'm') cmd = { type: 'mute', id: tabs.active.id }
      if (input.shift && (key === 'pageup' || key === 'pagedown')) {
        const neighbor = tabs.pages[tabs.pages.indexOf(tabs.active) + (key === 'pageup' ? -1 : 1)]
        if (neighbor) cmd = { type: 'reorder', from: tabs.active.id, to: neighbor.id }
      }
      if (key === 't') cmd = { type: input.shift ? 'reopen' : 'new' }
      if (key === 'w') cmd = { type: 'close', id: tabs.active.id }
      if (key === 'r') cmd = { type: 'reload' }
      if (key === 'd') cmd = { type: 'bookmark' }
      if (key === 'p' && input.shift) cmd = { type: 'panel', panel: 'vault' }
      if (Object.hasOwn(byKey, key)) cmd = { type: 'panel', panel: panel === byKey[key] ? null : byKey[key] }
      if (['=', '+', '-', '0'].includes(key))
        cmd = { type: 'zoom', id: key === '0' ? 0 : key === '-' ? -1 : 1 }
      const count = tabs.pages.length
      if (key === 'tab') {
        const index = (tabs.pages.indexOf(tabs.active) + (input.shift ? -1 : 1) + count) % count
        cmd = { type: 'select', id: tabs.pages[index].id }
      }
      if (/^[1-9]$/.test(key) && (key === '9' || +key <= count))
        cmd = { type: 'select', id: tabs.pages[key === '9' ? count - 1 : +key - 1].id }
    }
    if (input.alt && key === 'arrowleft') cmd = { type: 'back' }
    if (input.alt && key === 'arrowright') cmd = { type: 'forward' }
    if (key === 'escape' && !panel && tabs.contents?.isLoadingMainFrame() && !tabs.active.home)
      cmd = { type: 'reload' }
    if (key === 'f6' && tabs.visibleSplit) cmd = { type: 'nextPane' }
    if (key === 'f5') cmd = { type: 'reload' }
    if (key === 'escape' && panel) cmd = { type: 'panel', panel: null }
    if (cmd) {
      event.preventDefault()
      command(cmd)
    }
  }

  web.on('will-download', (event, item, source) => {
    if (
      !win.isFocused() ||
      source !== tabs.contents ||
      panel ||
      tabs.active.home ||
      !webURL(item.getURL()) ||
      pending.size >= 4
    ) {
      event.preventDefault()
      return
    }
    // With no save path supplied, Electron asks the user where to save each file.
    item.setSaveDialogOptions({ title: 'Save download', properties: ['showOverwriteConfirmation'] })
    const record = { id: randomUUID(), file: item.getFilename(), state: 'progressing', progress: 0 }
    downloads.unshift(record)
    pending.set(record.id, item)
    const progress = () => {
      record.progress = Math.round((100 * item.getReceivedBytes()) / (item.getTotalBytes() || Infinity))
      update()
    }
    item.on('updated', progress)
    item.once('done', (_event, status) => {
      pending.delete(record.id)
      record.state = status
      update()
    })
    update()
  })

  tabs.add()
  ready = true
  await win.loadURL(shellURL)
  win.show()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start)
}
