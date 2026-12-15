import { Menu, WebContentsView, ipcMain, type BrowserWindow, type Session, type Input } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { httpsOrigin, webURL, type Tab, type Login, type Link } from './shared.ts'

type Page = { id: number; view?: WebContentsView; url: string; error?: string; title: string; home: boolean }

export class Tabs {
  private host: BrowserWindow
  private partition: Session
  private changed: () => void
  private input: (event: Electron.Event, input: Input) => void
  private nextId = 1
  private closed: string[] = []
  private attached?: WebContentsView
  pages: Page[] = []
  active!: Page
  history: Link[] = []
  matches = ''
  findText = ''

  constructor(
    host: BrowserWindow,
    partition: Session,
    changed: () => void,
    input: (event: Electron.Event, input: Input) => void,
  ) {
    this.host = host
    this.partition = partition
    this.changed = changed
    this.input = input
  }

  get contents() {
    return this.active?.view?.webContents
  }

  snapshot(page: Page): Tab {
    const wc = page.view?.webContents
    const history = wc?.navigationHistory
    return {
      id: page.id,
      title: page.home ? 'New Tab' : page.title || page.url,
      url: page.home ? '' : page.url,
      loading: !page.home && !!wc?.isLoading(),
      error: page.home ? undefined : page.error,
      forward: page.home ? !!wc : !!history?.canGoForward(),
      zoom: Math.round((wc?.getZoomFactor() ?? 1) * 100),
    }
  }

  layout(covered: boolean, finding: boolean) {
    const page = this.active
    const view = !page || page.home || page.error || covered ? undefined : page.view
    if (this.attached && this.attached !== view) this.host.contentView.removeChildView(this.attached)
    if (view) {
      if (this.attached !== view) this.host.contentView.addChildView(view)
      const [width, height] = this.host.getContentSize()
      const y = finding ? 134 : 92
      view.setBounds({ x: 0, y, width, height: Math.max(0, height - y) })
    }
    this.attached = view
  }

  private visit(page: Page, url: string) {
    if (!webURL(url)) return
    page.url = url
    page.title = page.view!.webContents.getTitle().slice(0, 256) || new URL(url).hostname
    page.error = undefined
    this.history = [{ url, title: page.title }, ...this.history.filter((entry) => entry.url !== url)].slice(
      0,
      300,
    )
    this.changed()
  }

  private createView(page: Page) {
    const view = new WebContentsView({
      webPreferences: {
        session: this.partition,
        preload: join(__dirname, 'fill.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        disableDialogs: true,
        navigateOnDragDrop: false,
        devTools: false,
      },
    })
    page.view = view
    const wc = view.webContents
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (
        page === this.active &&
        this.attached === view &&
        webURL(url) &&
        ['foreground-tab', 'background-tab', 'new-window'].includes(disposition)
      )
        this.add(url, disposition !== 'background-tab')
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event) => {
      if (!webURL(event.url)) event.preventDefault()
    })
    wc.on('will-redirect', (event) => {
      if (event.isMainFrame && !webURL(event.url)) event.preventDefault()
    })
    wc.on('will-attach-webview', (event) => event.preventDefault())
    wc.on('before-input-event', this.input)
    wc.on('did-start-loading', this.changed)
    wc.on('did-stop-loading', this.changed)
    wc.on('did-navigate', (_event, url) => this.visit(page, url))
    wc.on('did-navigate-in-page', (_event, url, main) => {
      if (main) this.visit(page, url)
    })
    wc.on('page-title-updated', (_event, title) => {
      page.title = title.slice(0, 256)
      const item = this.history.find((entry) => entry.url === page.url)
      if (item) item.title = page.title
      this.changed()
    })
    wc.on('did-fail-load', (_event, code, error, url, main) => {
      if (main && code !== -3) {
        if (webURL(url)) page.url = url
        page.error = error || 'Page unavailable'
        page.title = 'Unable to load page'
        this.changed()
      }
    })
    wc.on('render-process-gone', () => {
      page.error = 'Tab stopped responding'
      this.changed()
    })
    wc.on('found-in-page', (_event, result) => {
      if (page !== this.active || !this.findText) return
      this.matches = result.matches ? result.activeMatchOrdinal + ' of ' + result.matches : 'No matches'
      this.changed()
    })
    wc.on('context-menu', (_event, params) => {
      if (page !== this.active || this.attached !== view) return
      const menu: Electron.MenuItemConstructorOptions[] = []
      const url = params.linkURL
      if (webURL(url)) menu.push({ label: 'Open link in new tab', click: () => this.add(url) })
      if (params.isEditable)
        menu.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
      else if (params.selectionText) menu.push({ role: 'copy' })
      else
        menu.push(
          { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => this.move(-1) },
          { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => this.move(1) },
          { label: 'Reload', click: () => wc.reload() },
        )
      Menu.buildFromTemplate(menu).popup({ window: this.host })
    })
    return wc
  }

  add(url = '', foreground = true) {
    const page: Page = { id: this.nextId++, url: '', title: '', home: true }
    this.pages.push(page)
    if (foreground) this.active = page
    if (url) this.navigate(url, page)
    else this.changed()
  }

  navigate(url: string, page = this.active) {
    if (!webURL(url)) return
    // While an existing page is visible, keep its committed address until navigation succeeds.
    if (!page.view || page.error) {
      page.url = url
      page.title = new URL(url).hostname
    }
    page.home = false
    page.error = undefined
    const wc = page.view?.webContents ?? this.createView(page)
    void wc.loadURL(url).catch(() => {
      /* did-fail-load handles errors */
    })
    this.changed()
    if (page === this.active && this.attached) wc.focus()
  }

  home() {
    this.active.home = true
    this.changed()
    this.host.webContents.focus()
  }

  move(direction: -1 | 1) {
    if (this.active.home && direction === 1) {
      this.active.home = !this.contents
    } else if (!this.active.home) {
      const history = this.contents?.navigationHistory
      if (direction === -1 && history?.canGoBack()) history.goBack()
      else if (direction === 1 && history?.canGoForward()) history.goForward()
      else if (direction === -1) return this.home()
    }
    this.changed()
  }

  reload() {
    if (this.active.home) return
    if (this.active.error) this.navigate(this.active.url)
    else if (this.contents?.isLoading()) this.contents.stop()
    else this.contents?.reload()
  }

  select(id: number) {
    const page = this.pages.find((item) => item.id === id)
    if (!page) return
    this.active = page
    this.changed()
    this.focus()
  }

  focus() {
    ;(this.attached?.webContents ?? this.host.webContents).focus()
  }

  close(id: number) {
    const index = this.pages.findIndex((item) => item.id === id)
    if (index < 0) return
    const [page] = this.pages.splice(index, 1)
    if (page.url) {
      this.closed.unshift(page.url)
      this.closed.length = Math.min(20, this.closed.length)
    }
    if (!this.pages.length) this.add()
    else if (this.active === page) this.select(this.pages[Math.min(index, this.pages.length - 1)].id)
    page.view?.webContents.close()
    this.changed()
  }

  reopen() {
    if (this.closed.length) this.add(this.closed.shift())
  }
  clearHistory() {
    this.closed = []
    this.history = []
  }
  reset() {
    const previous = this.pages
    this.pages = []
    this.add()
    this.clearHistory()
    for (const page of previous) page.view?.webContents.close()
    this.focus()
  }
  destroy() {
    for (const page of this.pages) page.view?.webContents.close()
  }

  find(text: string, next?: boolean) {
    const wc = this.contents
    if (!wc) return
    const again = text === this.findText && next !== undefined
    this.findText = text
    if (text) wc.findInPage(text, { forward: next !== false, findNext: again })
    else {
      this.matches = ''
      wc.stopFindInPage('clearSelection')
    }
  }

  zoom(step: number) {
    const wc = this.contents
    if (!wc || this.active.home) return
    wc.setZoomFactor(
      step === 0 ? 1 : Math.max(0.5, Math.min(2.5, wc.getZoomFactor() + 0.1 * Math.sign(step))),
    )
    this.changed()
  }

  async fill(login: Login & { password: string }): Promise<boolean> {
    const wc = this.contents
    if (
      !wc ||
      this.active.home ||
      this.active.error ||
      wc.isLoadingMainFrame() ||
      httpsOrigin(wc.getURL()) !== login.origin ||
      httpsOrigin(this.active.url) !== login.origin
    )
      return false
    const frame = wc.mainFrame
    const token = randomUUID()
    return new Promise((resolve) => {
      const done = (success: boolean) => {
        clearTimeout(timer)
        ipcMain.removeListener('fill-result', result)
        resolve(success)
      }
      const result = (event: Electron.IpcMainEvent, id: string, success: boolean) => {
        if (event.sender === wc && event.senderFrame === frame && token === id) done(success === true)
      }
      const timer = setTimeout(() => done(false), 1800)
      ipcMain.on('fill-result', result)
      try {
        frame.send('fill', token, login)
      } catch {
        done(false)
      }
    })
  }
}
