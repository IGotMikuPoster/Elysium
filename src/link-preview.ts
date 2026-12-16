import { randomUUID } from 'node:crypto'
import { clipboard, type BrowserWindow } from 'electron'
import type { Tabs, Page } from './tabs.ts'
import type { SiteSettings } from './site-settings.ts'
import type { AdBlocker } from './blocker.ts'
import { cleanLink, webURL } from './shared.ts'
import { peekBounds, type PeekState, type PeekAction } from './peek-model.ts'

// A preview owns a single live browser view until the user either discards it
// or promotes it into the current Space. Never clone its document or reload on keep.
export class LinkPreview {
  private host: BrowserWindow
  private tabs: Tabs
  private source: Page
  private sourceRevision: number
  private space: string
  private sites: SiteSettings
  private blocker: AdBlocker
  private token = randomUUID()
  private contentReady = false
  private focusPending = false
  private attached = false
  private finished = false
  private refresh: () => void
  private notice?: string
  private timer?: ReturnType<typeof setTimeout>
  private hover?: string
  readonly page: Page

  constructor(
    host: BrowserWindow,
    tabs: Tabs,
    url: string,
    env: { sites: SiteSettings; blocker: AdBlocker },
    refresh: () => void,
  ) {
    this.host = host
    this.tabs = tabs
    this.sites = env.sites
    this.blocker = env.blocker
    this.source = tabs.active
    this.space = tabs.space.id
    this.sourceRevision = tabs.pageRevision(this.source)
    this.refresh = refresh
    this.page = tabs.previewPage(url)
    this.contents.on('update-target-url', this.over)
    this.contents.on('did-start-navigation', this.start)
    this.contents.on('dom-ready', this.ready)
    this.contents.on('did-stop-loading', this.stopped)
    this.contents.once('destroyed', this.lost)
  }

  get contents() {
    return this.page.view!.webContents
  }
  get id() {
    return this.token + '-' + this.tabs.pageRevision(this.page)
  }
  valid() {
    return (
      !this.finished &&
      !this.contents.isDestroyed() &&
      this.tabs.active === this.source &&
      this.tabs.space.id === this.space &&
      this.tabs.pageRevision(this.source) === this.sourceRevision &&
      !this.source.home &&
      !this.source.error &&
      !!this.tabs.contents &&
      !this.tabs.contents.isDestroyed()
    )
  }
  get snapshot(): PeekState {
    const wc = this.contents
    const history = wc.navigationHistory
    return {
      id: this.id,
      source: this.source.url,
      url: this.page.url,
      title: this.page.title,
      back: history.canGoBack(),
      forward: history.canGoForward(),
      muted: wc.isAudioMuted(),
      blocked: this.blocker.snapshot(wc).blocked,
      loading: !this.page.error && (wc.isLoadingMainFrame() || !this.attached),
      error: this.page.error,
      notice: this.notice,
      hover: this.hover,
    }
  }

  private over = (_event: Electron.Event, url: string) => {
    const value = webURL(url)?.href
    if (this.hover === value) return
    this.hover = value
    this.refresh()
  }
  private start = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (!event.isMainFrame) return
    this.hover = undefined
    this.notice = undefined
  }
  private lost = () => this.refresh()
  private ready = () => {
    if (!this.valid() || this.page.error || !webURL(this.contents.getURL())) return
    this.contentReady = true
    this.refresh()
    if (this.focusPending && this.host.isFocused()) this.focus()
    this.focusPending = false
  }
  private stopped = () => {
    // A stopped first navigation or a download can leave a blank native view.
    if (!this.contents.isDestroyed() && !this.contents.getURL() && !this.page.error) {
      this.page.error = 'No page was loaded. The request may have stopped or returned a download.'
      this.refresh()
    }
  }
  message(text: string) {
    if (this.finished) return
    clearTimeout(this.timer)
    this.notice = text
    this.refresh()
    this.timer = setTimeout(() => {
      this.notice = undefined
      this.refresh()
    }, 3000)
  }

  navigate(url: string) {
    if (!this.valid() || !webURL(url)) return
    this.page.error = undefined
    void this.contents.loadURL(url).catch(() => {
      // Native navigation events own the error state, including superseded loads.
      if (this.valid() && !this.contents.isLoadingMainFrame()) this.stopped()
    })
    this.focus()
  }
  layout() {
    if (this.finished || this.contents.isDestroyed()) return
    if (this.page.error) {
      this.contentReady = false
      this.detach()
      return
    }
    const [width, height] = this.host.getContentSize()
    const view = this.page.view!
    view.setBounds(peekBounds(width, height))
    // The themed loading surface stays visible until the initial document
    // is ready, so a blank white WebContents never covers the source.
    if (this.contentReady && !this.attached) {
      this.host.contentView.addChildView(view)
      this.attached = true
    }
  }
  private detach() {
    if (this.attached && !this.host.isDestroyed()) this.host.contentView.removeChildView(this.page.view!)
    this.attached = false
  }

  focus() {
    if (!this.valid()) return
    this.focusPending = !this.attached
    if (this.attached) this.contents.focus()
  }
  focusControls() {
    this.focusPending = false
    this.host.webContents.focus()
  }
  zoom(step: number) {
    this.sites.zoom(this.page, step)
    this.refresh()
  }
  async action(action: PeekAction, dismiss: () => void) {
    if (!this.valid()) return
    const wc = this.contents
    const history = wc.navigationHistory
    switch (action) {
      case 'close':
        return dismiss()
      case 'focus':
        return this.focus()
      case 'back':
        if (history.canGoBack()) history.goBack()
        break
      case 'forward':
        if (history.canGoForward()) history.goForward()
        break
      case 'reload':
        if (wc.isLoadingMainFrame()) wc.stop()
        else if (this.page.error || !wc.getURL()) this.navigate(this.page.url)
        else wc.reload()
        break
      case 'mute':
        this.sites.toggleMute(this.page)
        this.refresh()
        return
      case 'copy': {
        const link = cleanLink(this.page.url)
        if (!link || !this.host.isFocused()) return
        const id = this.id
        const success = await clipboard.writeText(link.url).then(
          () => true,
          () => false,
        )
        if (this.valid() && this.id === id)
          this.message(!success ? 'Could not copy link' : link.removed ? 'Clean link copied' : 'Link copied')
        return
      }
      case 'new':
      case 'split':
      case 'background':
        if (
          !this.attached ||
          this.page.error ||
          wc.isLoadingMainFrame() ||
          !webURL(wc.getURL()) ||
          wc.getURL() !== this.page.url
        )
          return
        this.finish(true)
        this.tabs.keepPreview(this.page, action)
        return dismiss()
    }
    this.focus()
  }

  private finish(keep: boolean) {
    if (this.finished) return
    this.finished = true
    clearTimeout(this.timer)
    this.detach()
    const wc = this.contents
    wc.removeListener('update-target-url', this.over)
    wc.removeListener('did-start-navigation', this.start)
    wc.removeListener('dom-ready', this.ready)
    wc.removeListener('did-stop-loading', this.stopped)
    wc.removeListener('destroyed', this.lost)
    if (!keep && !wc.isDestroyed()) wc.close()
  }
  dispose() {
    this.finish(false)
  }
}
