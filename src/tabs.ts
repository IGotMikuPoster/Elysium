import {
  Menu,
  clipboard,
  View,
  WebContentsView,
  ipcMain,
  type BrowserWindow,
  type Session,
  type Input,
} from 'electron'
import type { SiteSettings } from './site-settings.ts'
import type { SiteRequest } from './site-model.ts'
import { readTrail, duplicateHistory } from './trail-model.ts'
import { toolAccelerator } from './hotkey-actions.ts'
import { archiveCleanup, forgetLayout, restoreCleanup, type CleanupUndo } from './cleanup-batch.ts'
import type { CleanupMode } from './cleanup-model.ts'
import { TabSleep } from './tab-sleep.ts'
import { builtins, engineFor, searchURL, type SearchEngine } from './search-engines.ts'
import { acrossQuery } from './across-model.ts'
import type { Preferences, FindOptions, MemoryRequest, MemoryResult } from './shared.ts'
import type { Fullscreen } from './fullscreen.ts'
import type { BrowsingHistory } from './history.ts'
import { articleFrom } from './reading.ts'
import type { Article, TabLayout, ClosedTab } from './shared.ts'
import type { AdBlocker } from './blocker.ts'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { cleanLink, httpsOrigin, webURL, type Tab, type Split, type Login, type Link } from './shared.ts'

import type { SpaceMeta, SavedSession } from './shared.ts'
import { reopenSelection } from './saved-model.ts'
import type { Catalog, SessionLayout, SessionPage } from './sessions.ts'
import { CHROME_HEIGHT, clampRatio, panes } from './workspace.ts'
import { tabColors, type TabGroup, type GroupChange, type GroupResult } from './shared.ts'
import { changeGroup, uniqueGroupName, type GroupState } from './group-actions.ts'
import { groupName, reorderGrouped, tidyGroups } from './tab-groups.ts'

type Environment = { web: Session; blocker: AdBlocker; sites: SiteSettings; prefs: Preferences }

type LinkHooks = {
  pick: (point: { x: number; y: number }) => void
  target: (tab: number, url: string) => void
  preview: (url: string, page: Page) => void
}

type PageHistory = NonNullable<ReturnType<typeof duplicateHistory>>

type SpaceLayout = Pick<SessionLayout, 'active' | 'tabGroups' | 'split'> & {
  pages: (SessionPage & { title?: string })[]
}

export type Page = {
  id: number
  view?: WebContentsView
  url: string
  error?: string
  failure?: string
  visit?: { id: string; time: number }
  title: string
  home: boolean
  parent?: number
  pinned: boolean
  muted: boolean
  siteAwake?: boolean
  position?: Tab['position']
  group?: string
}

export type SpaceState = GroupState<Page> & {
  meta: SpaceMeta
  active: Page
  split: Split | null
  cleanupUndo?: CleanupUndo
  closed: (ClosedTab & { parent?: number; lastGroup?: TabGroup; navigation?: PageHistory })[]
}

export class Tabs {
  private environment: () => Environment
  private endPrivate: () => void
  private groups = new Map<string, SpaceState>()
  private current!: SpaceState
  private host: BrowserWindow
  private changed: () => void
  private input: (event: Electron.Event, input: Input) => void
  private nextId = 1
  private sleeper: TabSleep
  private sweeping = false
  private attached = new Set<WebContentsView>()
  // A native parent clips page views below the suggestions without resizing a site's viewport.
  private clip = new View()
  private clipping = false
  private focusChanged: () => void
  private openOutput: (panel: 'print' | 'capture' | 'across' | 'media', selection?: string) => void
  private links: LinkHooks
  private target?: { page: Page; url: string }
  private staged = new Map<WebContentsView, { focus: boolean }>()
  private fullscreen: Fullscreen
  private history: BrowsingHistory
  get space() {
    return this.current.meta
  }
  get tabGroups() {
    return this.current.tabGroups
  }
  get groupUndo() {
    return !!this.current.groupUndo
  }
  updateGroup(request: GroupChange): GroupResult {
    if (request.type === 'newTab') {
      const group = this.tabGroups.find((g) => g.id === request.id)
      if (!group) return { error: 'This group is no longer available.' }
      group.collapsed = false
      this.add('', true, undefined, false, false, group.id)
      return {}
    }
    const result = changeGroup(this.current, request)
    if (!result.error) {
      if (request.type !== 'toggle') this.current.cleanupUndo = undefined
      this.changed()
    }
    return result
  }
  get privateMode() {
    return this.space.id === 'private'
  }
  get pages() {
    return this.current.pages
  }
  get active() {
    return this.current.active
  }
  set active(page: Page) {
    this.current.active = page
  }
  get split() {
    return this.current.split
  }
  set split(value: Split | null) {
    this.current.split = value
  }
  get closed() {
    return this.current.closed
  }
  matches = ''
  findOptions: FindOptions = { query: '', matchCase: false }
  private findTicket?: number

  constructor(
    host: BrowserWindow,
    history: BrowsingHistory,
    environment: () => Environment,
    endPrivate: () => void,
    changed: () => void,
    input: (event: Electron.Event, input: Input) => void,
    focusChanged: () => void,
    fullscreen: Fullscreen,
    links: LinkHooks,
    openOutput: (panel: 'print' | 'capture' | 'across' | 'media', selection?: string) => void,
  ) {
    this.links = links
    this.openOutput = openOutput
    this.fullscreen = fullscreen
    this.history = history
    this.sleeper = new TabSleep(changed)
    this.environment = environment
    this.endPrivate = endPrivate
    this.host = host
    this.changed = changed
    this.input = input
    this.focusChanged = focusChanged
  }

  private blank(): Page {
    return { id: this.nextId++, url: '', title: '', home: true, pinned: false, muted: false }
  }

  private makeGroup(meta: SpaceMeta, layout?: SpaceLayout): SpaceState {
    const pages = layout?.pages.map((page) => ({
      ...page,
      title: page.title ?? (page.url ? new URL(page.url).hostname : ''),
      home: !page.url,
    })) ?? [this.blank()]
    const active = pages.find((page) => page.id === layout?.active) ?? pages[0]
    const group: SpaceState = {
      meta,
      pages,
      active,
      tabGroups: layout?.tabGroups ?? [],
      split: layout?.split ?? null,
      closed: [],
    }
    this.groups.set(meta.id, group)
    return group
  }

  init(catalog: Catalog, layouts: SessionLayout[]) {
    for (const layout of layouts)
      for (const page of layout.pages) this.nextId = Math.max(this.nextId, page.id + 1)
    for (const meta of catalog.spaces)
      this.makeGroup(
        meta,
        layouts.find((layout) => layout.id === meta.id),
      )
    this.current = this.groups.get(catalog.current)!
  }

  summaries() {
    return Array.from(this.groups.values(), ({ meta, pages }) => ({
      ...meta,
      count: pages.length,
      playing: pages.some(
        (page) => page.view?.webContents.isCurrentlyAudible() && !page.view.webContents.isAudioMuted(),
      ),
    }))
  }

  get mediaPlaying() {
    for (const { meta, pages } of this.groups.values()) {
      if ((meta.id === 'private') !== this.privateMode) continue
      if (pages.some((page) => page.view && !page.error && this.sleeper.isPlaying(page))) return true
    }
    return false
  }

  mediaPages() {
    const groups = [
      this.current,
      ...[...this.groups.values()].filter(
        (group) => !this.privateMode && group !== this.current && group.meta.id !== 'private',
      ),
    ]
    return groups.flatMap(({ meta, pages }) =>
      pages
        .filter((page) => page.view && !page.error)
        .map((page) => ({
          space: meta.id,
          spaceName: meta.name,
          page,
          playing: this.sleeper.isPlaying(page),
        })),
    )
  }

  ownsMedia(page: Page, space: string) {
    return (space === 'private') === this.privateMode && !!this.groups.get(space)?.pages.includes(page)
  }

  mediaInteraction(page: Page, mute: boolean) {
    this.sleeper.touch(page)
    if (mute) {
      this.environment().sites.toggleMute(page)
      this.changed()
    }
  }

  otherTabs() {
    if (this.privateMode) return []
    return [...this.groups.values()]
      .filter((group) => group !== this.current && group.meta.id !== 'private')
      .flatMap((group) =>
        group.pages
          .filter((page) => !page.home)
          .map((page) => ({
            spaceName: group.meta.name,
            groupName: group.tabGroups.find((g) => g.id === page.group)?.name,
            id: page.id,
            title: page.title || page.url,
            url: page.url,
          })),
      )
  }

  jumpTab(id: number) {
    if (this.privateMode) return
    for (const group of this.groups.values()) {
      if (group.meta.id === 'private') continue
      const page = group.pages.find((page) => page.id === id)
      if (!page) continue
      group.active = page
      this.chooseSpace(group.meta.id)
      return group.meta.id
    }
  }

  layouts(): SessionLayout[] {
    return Array.from(this.groups.values())
      .filter((group) => group.meta.id !== 'private')
      .map((group) => ({
        id: group.meta.id,
        active: group.active.id,
        split: group.split,
        tabGroups: group.tabGroups,
        pages: group.pages.map(({ id, url, parent, pinned, muted, position, home, group }) => ({
          group,
          id,
          url: home ? '' : url,
          parent,
          pinned,
          muted,
          position,
        })),
      }))
  }

  reopenSession(session: SavedSession, ids: number[], create?: () => SpaceMeta | undefined): boolean {
    if (this.privateMode) return false
    const layout = reopenSelection(session, ids, this.nextId, create ? undefined : this.tabGroups)
    if (!layout) return false
    // Commit a new Space only after we have a complete, usable layout for it.
    const meta = create?.()
    if (create && !meta) return false
    this.nextId += layout.pages.length
    if (meta) {
      this.makeGroup(meta, layout)
      this.chooseSpace(meta.id)
    } else {
      forgetLayout(this.current)
      this.pages.push(...layout.pages.map((page) => ({ ...page, home: false })))
      this.tabGroups.push(...layout.tabGroups)
      tidyGroups(this.pages, this.tabGroups)
      this.changed()
    }
    return true
  }

  chooseSpace(id: string, create?: SpaceMeta) {
    const group = this.groups.get(id) ?? (create ? this.makeGroup(create) : undefined)
    if (!group) return
    this.focusChanged()
    this.current = group
    this.matches = ''
    this.findOptions = { query: '', matchCase: false }
    this.findTicket = undefined
    this.changed()
    this.focus()
  }

  discardPrivate(returnTo: string) {
    const group = this.groups.get('private')
    if (!group) return
    this.groups.delete('private')
    if (group === this.current) this.chooseSpace(returnTo)
    else this.changed()
    for (const page of group.pages) page.view?.webContents.close()
  }

  removeSpace(id: string) {
    const target = [...this.groups.values()][0]
    const source = this.groups.get(id)
    if (!source || source === target || id === 'private') return
    this.groups.delete(id)
    forgetLayout(target)
    const remap = new Map<string, string>()
    for (const group of source.tabGroups) {
      const id = randomUUID()
      remap.set(group.id, id)
      target.tabGroups.push({ ...group, id, name: uniqueGroupName(group.name, target.tabGroups) })
    }
    for (const page of source.pages) {
      if (page.group) page.group = remap.get(page.group)
      target.pages.push(page)
    }
    tidyGroups(target.pages, target.tabGroups)
    if (source === this.current) {
      target.active = source.active
      if (source.split) target.split = source.split
      this.chooseSpace(target.meta.id)
    } else this.changed()
  }

  transfer(id: number, space: string) {
    const page = this.get(id)
    const target = this.groups.get(space)
    if (!page || !target || target === this.current || space === 'private' || this.privateMode) return
    this.pages.splice(this.pages.indexOf(page), 1)
    forgetLayout(this.current)
    forgetLayout(target)
    page.group = undefined
    tidyGroups(this.pages, this.tabGroups)
    for (const child of this.pages) if (child.parent === id) child.parent = page.parent
    page.parent = undefined
    page.position = undefined
    const sibling = this.split?.ids.find((other) => other !== id)
    if (this.split?.ids.includes(id)) this.split = null
    if (!this.pages.length) this.pages.push(this.blank())
    if (this.active === page) this.active = this.pages.find((item) => item.id === sibling) ?? this.pages[0]
    target.pages.push(page)
    target.pages.sort((a, b) => Number(b.pinned) - Number(a.pinned))
    target.active = page
    this.changed()
    this.focus()
  }

  private owner(page: Page) {
    return [...this.groups.values()].find((group) => group.pages.includes(page))
  }

  get contents() {
    return this.active?.view?.webContents
  }

  snapshot(page: Page): Tab {
    const wc = page.view?.webContents
    const history = wc?.navigationHistory
    return {
      id: page.id,
      icon: wc && !page.home && !page.error ? this.environment().sites.icons.key(wc, page.url) : undefined,
      group: page.group,
      parent: page.parent,
      position: page.position,
      parked: !page.home && !page.view,
      pinned: page.pinned,
      ...this.environment().sites.status(page),
      audible: wc?.isCurrentlyAudible() ?? false,
      title: page.home ? 'New Tab' : page.title || page.url,
      url: page.home ? '' : page.url,
      loading: !page.home && !!(page.error ? wc?.isLoadingMainFrame() : wc?.isLoading()),
      error: page.home ? undefined : page.error,
      forward: page.home ? !!wc : !!history?.canGoForward(),
    }
  }

  get visibleSplit() {
    return this.split && this.split.ids.includes(this.active?.id) ? this.split : null
  }

  // A full capture temporarily changes Chromium's viewport. Keep the surface
  // attached outside the window until Chromium finishes restoring the page,
  // even when the editor closes or the user moves to another tab meanwhile.
  stageCapture() {
    const view = this.active.view
    if (!view || this.attached.has(view) || this.staged.has(view)) return
    const bounds = view.getBounds()
    const pending = { focus: false }
    this.staged.set(view, pending)
    view.setBounds({ ...bounds, x: -bounds.width - 16, y: 0 })
    this.host.contentView.addChildView(view)
    return () => {
      this.staged.delete(view)
      if (this.host.isDestroyed()) return
      this.host.contentView.removeChildView(view)
      this.changed()
      if (
        pending.focus &&
        this.active.view === view &&
        this.attached.has(view) &&
        this.host.webContents.isFocused()
      )
        view.webContents.focus()
    }
  }

  layout(covered: boolean, finding: boolean, suggestions = 0, tabLayout?: TabLayout, bookmarks = false) {
    this.sleeper.foreground(this.current)
    const fullscreenInset = this.fullscreen.inset
    const full = fullscreenInset !== undefined
    const split = full ? null : this.visibleSplit
    const [width, height] = this.host.getContentSize()
    const bounds = full
      ? [{ x: 0, y: 0, width, height }]
      : panes(width, height, finding, split, tabLayout, bookmarks)
    const shown = covered || !this.active ? [] : split ? split.ids.map((id) => this.get(id)) : [this.active]
    // Keep the full viewport stable and attached when the browser's exit strip comes and goes.
    const top = fullscreenInset ?? CHROME_HEIGHT + suggestions
    const clip =
      (full || suggestions > 0) && !covered && shown.some((page) => page && !page.home && !page.error)
    if (clip !== this.clipping) {
      const previous = this.clipping ? this.clip : this.host.contentView
      for (const view of this.attached) previous.removeChildView(view)
      this.attached.clear()
      if (clip) this.host.contentView.addChildView(this.clip)
      else this.host.contentView.removeChildView(this.clip)
      this.clipping = clip
    }
    const container = clip ? this.clip : this.host.contentView
    if (clip) this.clip.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
    const next = new Set<WebContentsView>()
    shown.forEach((page, index) => {
      if (!page || page.home || page.error) return
      if (!page.view) {
        const wc = this.createView(page)
        void this.sleeper.wake(page, wc).catch(() => {
          /* did-fail-load handles errors */
        })
      }
      if (!page.view || this.staged.has(page.view)) return
      const rect = bounds[index]
      page.view.setBounds(clip ? { ...rect, y: rect.y - top } : rect)
      next.add(page.view)
    })
    for (const view of this.attached) if (!next.has(view)) container.removeChildView(view)
    for (const view of next) if (!this.attached.has(view)) container.addChildView(view)
    this.attached = next
    if (this.target && !this.onScreen(this.target.page)) this.clearTarget()
  }

  private onScreen(page: Page) {
    return page === this.active && !!page.view && this.attached.has(page.view) && !page.home && !page.error
  }

  clearTarget() {
    const prior = this.target
    this.target = undefined
    if (prior) this.links.target(prior.page.id, '')
  }

  previewTarget() {
    const over = this.target
    if (over && this.onScreen(over.page)) this.links.preview(over.url, over.page)
  }

  get(id: number) {
    return this.pages.find((page) => page.id === id)
  }

  private activate(page: Page) {
    if (this.active === page) return
    this.focusChanged()
    this.active = page
    this.changed()
  }

  pair(id?: number, url?: string) {
    this.fullscreen.exit({ focus: false })
    const left = this.active
    const right = id === undefined ? this.add(url, false, left.id) : this.get(id)
    if (!right || right === left) return
    this.split = { ids: [left.id, right.id], ratio: 0.5 }
    this.select(right.id)
  }

  unpair() {
    this.split = null
    this.changed()
    this.focus()
  }

  swap() {
    const split = this.visibleSplit
    if (!split) return
    split.ids.reverse()
    this.changed()
  }

  resize(value: number) {
    const split = this.visibleSplit
    if (!split || !Number.isFinite(value)) return
    split.ratio = clampRatio(value)
    this.changed()
  }

  pane(id: number, url?: string) {
    const page = this.get(id)
    if (!page || !this.visibleSplit?.ids.includes(id)) return
    this.activate(page)
    if (url) this.navigate(url, page)
  }

  private visit(page: Page, url: string) {
    if (!webURL(url)) return
    page.url = url
    page.title = page.view!.webContents.getTitle().slice(0, 256) || new URL(url).hostname
    page.error = undefined
    page.failure = undefined
    const group = this.owner(page)
    if (!this.sleeper.isWake(page, url) && group)
      page.visit = this.history.visit(group.meta.id, url, page.title)
    this.changed()
  }

  private createView(page: Page, preview = false) {
    const view = new WebContentsView({
      webPreferences: {
        session: this.environment().web,
        zoomMode: 'isolated',
        preload: join(__dirname, 'fill.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        disableDialogs: true,
        disableHtmlFullscreenWindowResize: true,
        navigateOnDragDrop: false,
        devTools: false,
      },
    })
    page.view = view
    const wc = view.webContents
    this.sleeper.watch(page, wc)
    this.fullscreen.watch(wc)
    this.environment().blocker.attach(wc)
    this.environment().sites.attach(page, wc, this.changed)
    this.environment().sites.icons.attach(wc, !preview, this.changed)
    wc.on('audio-state-changed', this.changed)
    wc.on('focus', () => {
      if (this.staged.has(view)) return this.host.webContents.focus()
      if (this.attached.has(view) && this.visibleSplit?.ids.includes(page.id)) this.activate(page)
    })
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (
        page === this.active &&
        this.attached.has(view) &&
        webURL(url) &&
        ['foreground-tab', 'background-tab', 'new-window'].includes(disposition)
      )
        this.add(url, disposition !== 'background-tab', page.id)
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
    wc.on('update-target-url', (_event, target) => {
      if (!this.onScreen(page) || !this.host.isFocused()) return
      const url = webURL(target)?.href
      if (!url) return this.clearTarget()
      if (this.target?.page === page && this.target.url === url) return
      this.target = { page, url }
      this.links.target(page.id, url)
    })
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && this.target?.page === page) this.clearTarget()
    })
    wc.ipc.on('peek-link', (event, url: unknown) => {
      if (
        wc.isDestroyed() ||
        event.senderFrame !== wc.mainFrame ||
        !this.host.isFocused() ||
        typeof url !== 'string' ||
        !webURL(url) ||
        wc.getURL() !== page.url
      )
        return
      if (this.onScreen(page) || !this.owner(page)) this.links.preview(url, page)
    })
    wc.on('did-start-loading', this.changed)
    wc.on('did-stop-loading', this.changed)
    wc.on('did-navigate', (_event, url) => {
      if (page === this.active) this.focusChanged()
      this.visit(page, url)
    })
    wc.on('did-navigate-in-page', (_event, url, main) => {
      if (main) this.visit(page, url)
    })
    wc.on('page-title-updated', (_event, title) => {
      if (page.error || page.view !== view) return
      page.title = title.slice(0, 256)
      const group = this.owner(page)
      if (group && page.visit) this.history.retitle(group.meta.id, page.visit, page.title)
      this.changed()
    })
    wc.on('did-fail-load', (_event, code, error, url, main) => {
      if (!main || code === -3 || page.view !== view) return
      // An error document is a native navigation entry but not a visit.
      // Its title must never rename the last working page in History.
      page.visit = undefined
      if (webURL(url)) page.url = url
      page.failure = randomUUID()
      page.error = error || 'Page unavailable'
      page.title = 'Unable to load page'
      this.changed()
    })
    wc.on('render-process-gone', () => {
      if (page.view !== view) return
      page.visit = undefined
      page.failure = randomUUID()
      page.error = 'Tab stopped responding'
      this.changed()
    })
    wc.on('found-in-page', (_event, result) => {
      if (
        page !== this.active ||
        wc !== this.contents ||
        this.findTicket !== result.requestId ||
        !result.finalUpdate
      )
        return
      this.matches = result.matches ? result.activeMatchOrdinal + ' of ' + result.matches : 'No matches'
      this.changed()
    })
    wc.on('context-menu', (_event, params) => {
      if (page !== this.active || !this.attached.has(view)) return
      const menu: Electron.MenuItemConstructorOptions[] = []
      const url = params.linkURL
      const clean = cleanLink(url)
      const source = wc.getURL()
      const sourceRevision = this.sleeper.revision(page)
      const save = (target: string) => {
        if (
          page !== this.active ||
          !this.attached.has(view) ||
          !this.host.isFocused() ||
          wc.isDestroyed() ||
          wc.getURL() !== source ||
          !webURL(target)
        )
          return
        wc.downloadURL(target)
      }
      if (clean)
        menu.push(
          {
            label: 'Preview link',
            accelerator: 'Alt+P',
            click: () => {
              if (
                this.onScreen(page) &&
                !wc.isDestroyed() &&
                wc.getURL() === source &&
                this.sleeper.revision(page) === sourceRevision
              )
                this.links.preview(url, page)
            },
          },
          { label: 'Open link in new tab', click: () => this.add(url, true, page.id) },
          { label: 'Open link in split view', click: () => this.pair(undefined, url) },
          { label: 'Save link as…', click: () => save(url) },
          { label: 'Copy link address', click: () => void clipboard.writeText(url).catch(() => {}) },
          {
            label: 'Copy clean link',
            visible: !!clean.removed,
            click: () => void clipboard.writeText(clean.url).catch(() => {}),
          },
          { type: 'separator' },
        )
      const media = params.mediaType
      if ((media === 'image' || media === 'video' || media === 'audio') && webURL(params.srcURL))
        menu.push(
          { label: 'Save ' + media + ' as…', click: () => save(params.srcURL) },
          { type: 'separator' },
        )
      if (params.isEditable)
        menu.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
      else if (params.selectionText) menu.push({ role: 'copy' })
      else
        menu.push(
          { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => this.move(-1) },
          { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => this.move(1) },
          { label: 'Reload', click: () => wc.reload() },
        )
      if (!params.isEditable) {
        const text = params.selectionText?.trim().replace(/\s+/gu, ' ')
        if (text && text.length <= 2048) {
          const { prefs } = this.environment()
          const { engine, customEngines } = prefs
          const primary = engineFor(engine, customEngines)
          const revision = this.sleeper.revision(page)
          const search = (provider: SearchEngine): Electron.MenuItemConstructorOptions => {
            const name = provider.name.replaceAll('&', '&&')
            const host = provider.id.startsWith('custom-') ? ' · ' + new URL(provider.template).host : ''
            const target = searchURL(provider, text)
            return {
              label: (provider === primary ? 'Search with ' : '') + name + host,
              enabled: !!target,
              click: () => {
                if (
                  !target ||
                  page !== this.active ||
                  !this.attached.has(view) ||
                  wc.isDestroyed() ||
                  wc.getURL() !== source ||
                  this.sleeper.revision(page) !== revision ||
                  this.environment().prefs !== prefs ||
                  engine !== prefs.engine ||
                  engineFor(provider.id, prefs.customEngines) !== provider
                )
                  return
                this.add(target, true, page.id)
              },
            }
          }
          if (primary) menu.push(search(primary))
          menu.push({
            label: 'Search selection with…',
            submenu: [...builtins, ...customEngines].filter((item) => item !== primary).map(search),
          })
        }
        const selection = acrossQuery(text)
        if (selection)
          menu.push({
            label: 'Find selection across tabs',
            click: () => {
              if (
                page === this.active &&
                this.attached.has(view) &&
                !wc.isDestroyed() &&
                wc.getURL() === source
              )
                this.openOutput('across', selection)
            },
          })
        const menuRevision = this.sleeper.revision(page)
        const preview = (panel: 'print' | 'capture' | 'media') => {
          if (
            page === this.active &&
            this.attached.has(view) &&
            !wc.isDestroyed() &&
            wc.getURL() === source &&
            this.sleeper.revision(page) === menuRevision
          )
            this.openOutput(panel)
        }
        const { adBlock, allowedSites } = this.environment().prefs
        const host = webURL(source)?.hostname
        if (host && adBlock && !allowedSites.includes(host) && !params.isEditable) {
          const zoom = wc.getZoomFactor()
          const point = { x: params.x / zoom, y: params.y / zoom }
          menu.push({
            label: 'Hide this element…',
            click: () => {
              if (
                this.onScreen(page) &&
                !wc.isDestroyed() &&
                wc.getURL() === source &&
                this.sleeper.revision(page) === menuRevision &&
                wc.getZoomFactor() === zoom
              )
                this.links.pick(point)
            },
          })
        }
        if (media === 'audio' || media === 'video')
          menu.push({
            label: 'Media controls…',
            accelerator: toolAccelerator(this.environment().prefs.hotkeys, 'media'),
            click: () => preview('media'),
          })
        menu.push(
          { type: 'separator' },
          {
            label: 'Page capture…',
            accelerator: toolAccelerator(this.environment().prefs.hotkeys, 'capture'),
            click: () => preview('capture'),
          },
          {
            label: 'Print…',
            accelerator: toolAccelerator(this.environment().prefs.hotkeys, 'print'),
            click: () => preview('print'),
          },
        )
      }
      Menu.buildFromTemplate(menu).popup({ window: this.host })
    })
    return wc
  }

  add(
    url: string | PageHistory = '',
    foreground = true,
    parent?: number,
    pinned = false,
    muted = false,
    group: string | undefined = parent ? this.get(parent)?.group : undefined,
  ) {
    const page = { ...this.blank(), pinned, muted }
    this.insertPage(page, parent, group, foreground)
    if (typeof url !== 'string') this.restoreHistory(page, url)
    else if (url) this.navigate(url, page)
    else this.changed()
    return page
  }

  private insertPage(page: Page, parent: number | undefined, group: string | undefined, foreground: boolean) {
    forgetLayout(this.current)
    page.group = !page.pinned && this.tabGroups.some((item) => item.id === group) ? group : undefined
    page.parent = parent && this.get(parent) ? parent : undefined
    const position = page.pinned
      ? this.pages.filter((p) => p.pinned).length
      : page.group && this.pages.some((item) => item.group === page.group)
        ? this.pages.findLastIndex((item) => item.group === page.group) + 1
        : this.pages.length
    this.pages.splice(position, 0, page)
    if (foreground) {
      this.focusChanged()
      this.active = page
    }
  }

  // This page uses normal site settings and sandboxing. Without an owner it
  // stays out of history, tab searches, saved layouts and the closed list.
  previewPage(url: string) {
    const page = { ...this.blank(), url, title: new URL(url).host, home: false, muted: true }
    this.createView(page, true)
    return page
  }

  keepPreview(page: Page, target: 'new' | 'background' | 'split') {
    const parent = this.active
    // Dismissing the panel commits this layout once. Attaching the old page
    // between removal and insertion would briefly paint it over the kept tab.
    this.insertPage(page, parent.id, parent.group, target !== 'background')
    this.environment().sites.icons.keep(page.view!.webContents)
    if (target === 'split') this.split = { ids: [parent.id, page.id], ratio: 0.5 }
    page.visit = this.history.visit(this.space.id, page.url, page.title)
  }

  openFolder(title: string, links: Link[]): GroupResult {
    if (!links.length || links.length > 100)
      return { error: 'Choose a folder with 1–100 bookmarks, including subfolders.' }
    if (links.some((link) => !webURL(link.url)))
      return { error: 'One of these bookmarks has an invalid address.' }
    const id = randomUUID()
    const name = uniqueGroupName(groupName(title.slice(0, 36)) || 'Bookmarks', this.tabGroups)
    const color = tabColors[this.tabGroups.length % tabColors.length]
    this.tabGroups.push({ id, name, color, collapsed: links.length > 6 })
    // Leave the background pages parked like restored tabs. Layout creates a
    // native view only when the page is actually displayed.
    const pages = links.map(({ url, title }) => ({ ...this.blank(), group: id, url, title, home: false }))
    forgetLayout(this.current)
    this.pages.push(...pages)
    this.focusChanged()
    this.active = pages[0]
    this.changed()
    return { group: id }
  }

  togglePin(id: number) {
    const page = this.get(id)
    if (!page) return
    this.pages.splice(this.pages.indexOf(page), 1)
    page.pinned = !page.pinned
    this.sleeper.touch(page)
    forgetLayout(this.current)
    page.group = undefined
    tidyGroups(this.pages, this.tabGroups)
    this.pages.splice(this.pages.filter((item) => item.pinned).length, 0, page)
    this.changed()
  }

  toggleMute(id: number) {
    const page = this.get(id)
    if (!page) return
    this.environment().sites.toggleMute(page)
    this.changed()
  }

  reorder(from: number, to: number) {
    if (!this.get(from) || !this.get(to) || from === to) return
    forgetLayout(this.current)
    reorderGrouped(this.pages, this.tabGroups, from, to)
    this.changed()
  }

  private copyHistory(page: Page): PageHistory | undefined {
    if (!page.url || page.error) return
    const wc = page.view?.webContents
    if (!wc) return this.sleeper.savedHistory(page)
    if (wc.isDestroyed()) return
    const trail = readTrail(wc.navigationHistory, '', false, 'all')
    const copy = duplicateHistory(trail)
    return copy?.entries[copy.index].url === page.url ? copy : undefined
  }

  private restoreHistory(page: Page, history: PageHistory) {
    const { url, title } = history.entries[history.index]
    page.url = url
    page.title = title
    page.home = false
    const wc = this.createView(page)
    // Only URL/title pairs were copied. The selected entry loads afresh.
    const fallback = () => {
      if (
        page.view?.webContents === wc &&
        !wc.isDestroyed() &&
        !wc.getURL() &&
        !wc.isLoading() &&
        !page.home &&
        !page.error &&
        page.url === url
      )
        this.navigate(url, page)
    }
    try {
      void wc.navigationHistory.restore(history).catch(fallback)
    } catch {
      fallback()
    }
    this.changed()
    if (page === this.active) this.focus()
  }

  duplicate(id: number) {
    const page = this.get(id)
    if (page)
      this.add(page.home ? '' : (this.copyHistory(page) ?? page.url), true, page.id, false, page.muted)
  }

  memoryRows() {
    const now = Date.now()
    return this.pages.map((page) => this.sleeper.row(this.current, page, now))
  }

  get cleanupCount() {
    return this.current.cleanupUndo?.removed.length ?? 0
  }

  cleanupInput() {
    return {
      tabs: this.pages.map((page) => this.snapshot(page)),
      memory: this.memoryRows(),
      tabGroups: this.tabGroups,
      active: this.active.id,
      split: this.split,
    }
  }

  undoCleanup() {
    const count = restoreCleanup(this.current)
    if (count) this.changed()
    return count
  }

  async releaseForCleanup(targets: Map<number, number>, current: () => boolean) {
    const space = this.current
    const released = new Set<number>()
    const valid = (page: Page) =>
      current() && this.current === space && this.sleeper.revision(page) === targets.get(page.id)
    const live: Page[] = []
    for (const page of space.pages) {
      if (!targets.has(page.id)) continue
      if (!page.view) released.add(page.id)
      else if (!this.staged.has(page.view)) live.push(page)
    }
    // Ask Chromium to run beforeunload and release each background page.
    // A refusal, timeout or a newly busy tab must leave it in the strip.
    await this.sleeper.batch(space, live, false, valid, (page) => released.add(page.id))
    return released
  }

  archiveCleanup(ids: Set<number>) {
    const count = archiveCleanup(this.current, ids, (page) => this.closedRecord(page))
    if (count) this.changed()
    return count
  }

  trackDownload(item: Electron.DownloadItem) {
    this.sleeper.download(this.active, item)
  }

  async memoryChange(
    request: Exclude<MemoryRequest, { type: 'timer' }>,
    valid: () => boolean,
  ): Promise<MemoryResult> {
    if (request.type === 'keep') return this.sleeper.keep(this.get(request.id), request.value)
    if (
      request.type !== 'sleep' ||
      !Array.isArray(request.targets) ||
      !request.targets.every(
        (target) => Number.isSafeInteger(target?.id) && Number.isSafeInteger(target.revision),
      )
    )
      return { error: 'Select tabs in this Space.' }
    const ids = new Map(request.targets.map(({ id, revision }) => [id, revision]))
    const candidates = this.pages.filter((page) => ids.has(page.id))
    const count = await this.sleeper.batch(
      this.current,
      candidates,
      false,
      (page) => valid() && this.sleeper.revision(page) === ids.get(page.id),
    )
    if (!count) return { error: 'No tabs could sleep. The pages may have changed or become busy.' }
    return {
      message:
        (count === 1 ? '1 tab is' : count + ' tabs are') +
        ' now sleeping.' +
        (count < ids.size ? ' Other tabs were kept awake.' : ''),
    }
  }

  async automaticSleep(running: () => boolean) {
    if (this.sweeping) return
    this.sweeping = true
    try {
      for (const group of this.groups.values()) {
        if (!group.meta.sleepMinutes || !running()) continue
        await this.sleeper.batch(
          group,
          group.pages,
          true,
          () => running() && this.groups.get(group.meta.id) === group,
        )
      }
    } finally {
      this.sweeping = false
    }
  }

  tabMenu(
    id: number,
    manage: (tab: number) => void,
    sleep: (tab: number) => void,
    cleanup: (anchor: number, mode: CleanupMode) => void,
  ) {
    const page = this.get(id)
    if (!page) return
    const memory = this.sleeper.row(this.current, page)
    Menu.buildFromTemplate([
      { label: 'New linked tab', click: () => this.add('', true, id) },
      { label: 'Duplicate tab', click: () => this.duplicate(id) },
      {
        label: 'Move to group',
        enabled: !page.pinned,
        submenu: [
          { label: 'New group…', click: () => manage(id) },
          ...this.tabGroups.map((group) => ({
            label: group.name.replaceAll('&', '&&'),
            enabled: page.group !== group.id,
            click: () => {
              this.updateGroup({ type: 'move', ids: [id], group: group.id })
            },
          })),
          {
            label: 'Remove from group',
            visible: !!page.group,
            click: () => {
              this.updateGroup({ type: 'move', ids: [id] })
            },
          },
        ],
      },
      {
        label: 'Move to Space',
        visible: !this.privateMode && this.groups.size > 1,
        submenu: this.summaries()
          .filter((group) => group.id !== 'private')
          .map((group) => ({
            label: group.name,
            enabled: group.id !== this.space.id,
            click: () => this.transfer(id, group.id),
          })),
      },
      { label: page.pinned ? 'Unpin tab' : 'Pin tab', click: () => this.togglePin(id) },
      {
        label: this.environment().sites.status(page).muted ? 'Unmute tab' : 'Mute tab',
        click: () => this.toggleMute(id),
      },
      {
        label: 'Keep awake',
        type: 'checkbox',
        visible: !!page.view && !page.home,
        checked: memory.keepAwake || !!page.siteAwake,
        enabled: !page.siteAwake,
        click: (item) => {
          this.sleeper.keep(this.get(id), item.checked)
        },
      },
      {
        label: 'Sleep tab…',
        visible: !!page.view && !page.home,
        enabled: memory.status === 'ready',
        click: () => {
          if (this.get(id) === page && this.sleeper.revision(page) === memory.revision) sleep(id)
        },
      },
      { type: 'separator' },
      {
        label: this.visibleSplit?.ids.includes(id)
          ? 'Exit split view'
          : id === this.active.id
            ? 'Split with a new tab'
            : 'Split with active tab',
        click: () =>
          this.visibleSplit?.ids.includes(id)
            ? this.unpair()
            : this.pair(id === this.active.id ? undefined : id),
      },
      { type: 'separator' },
      {
        label: 'Tab cleanup…',
        accelerator: toolAccelerator(this.environment().prefs.hotkeys, 'cleanup'),
        click: () => cleanup(id, 'duplicates'),
      },
      { label: 'Close other tabs…', enabled: this.pages.length > 1, click: () => cleanup(id, 'others') },
      {
        label: 'Close tabs to the right…',
        enabled: this.pages.at(-1) !== page,
        click: () => cleanup(id, 'right'),
      },
      { label: 'Close tab', click: () => this.close(id) },
      { label: 'Reopen closed tab', enabled: this.closed.length > 0, click: () => this.reopen() },
    ]).popup({ window: this.host })
  }

  navigate(url: string, page = this.active) {
    if (!webURL(url)) return
    // While an existing page is visible, keep its committed address until navigation succeeds.
    if (!page.view) {
      page.url = url
      page.title = new URL(url).hostname
    }
    // Leave the native error document detached until a working page commits.
    // If the user stops a retry, the original recovery screen is still usable.
    page.home = false
    const wc = page.view?.webContents ?? this.createView(page)
    void wc.loadURL(url).catch(() => {
      /* did-fail-load handles errors */
    })
    this.changed()
    if (page === this.active && this.attached.has(page.view!)) wc.focus()
  }

  home() {
    this.active.home = true
    this.changed()
    this.host.webContents.focus()
  }

  goToEntry(index: number) {
    const wc = this.contents
    if (!wc || wc.isDestroyed()) return
    const history = wc.navigationHistory
    if (index !== history.getActiveIndex()) history.goToIndex(index)
    this.active.home = false
    this.changed()
    this.focus()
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
    if (this.active.error && !this.contents?.isLoadingMainFrame()) this.navigate(this.active.url)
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
    const view = this.active?.view
    const pending = view && this.staged.get(view)
    if (pending) pending.focus = true
    if (view && this.attached.has(view)) view.webContents.focus()
    else this.host.webContents.focus()
  }

  private closedRecord(
    page: Page,
    lastGroup = this.tabGroups.find((g) => g.id === page.group),
  ): SpaceState['closed'][number] {
    return {
      navigation: this.copyHistory(page),
      id: randomUUID(),
      title: page.title || new URL(page.url).hostname,
      time: Date.now(),
      count: 1,
      url: page.url,
      pinned: page.pinned,
      muted: page.muted,
      parent: page.parent,
      groupName: lastGroup?.name,
      lastGroup: lastGroup ? { ...lastGroup } : undefined,
    }
  }

  close(id: number) {
    const index = this.pages.findIndex((item) => item.id === id)
    if (index < 0) return
    if (this.privateMode && this.pages.length === 1) return this.endPrivate()
    const [page] = this.pages.splice(index, 1)
    forgetLayout(this.current)
    const lastGroup = this.tabGroups.find((g) => g.id === page.group)
    tidyGroups(this.pages, this.tabGroups)
    const sibling = this.split?.ids.includes(id) ? this.split.ids.find((other) => other !== id) : undefined
    if (sibling) this.split = null
    if (page.url) {
      this.closed.unshift(this.closedRecord(page, lastGroup))
      this.closed.length = Math.min(20, this.closed.length)
    }
    for (const child of this.pages) if (child.parent === id) child.parent = page.parent
    if (!this.pages.length) this.add()
    else if (this.active === page)
      this.select(sibling ?? this.pages[Math.min(index, this.pages.length - 1)].id)
    this.changed()
    page.view?.webContents.close()
  }

  recent(): ClosedTab[] {
    if (this.privateMode) return []
    return this.closed.map(({ id, title, url, time, count, pinned, muted, groupName }) => ({
      id,
      title,
      url,
      time,
      count,
      pinned,
      muted,
      groupName,
    }))
  }

  takeClosed(id: string, restore: boolean) {
    const index = this.closed.findIndex((tab) => tab.id === id)
    if (index < 0) return
    this.current.cleanupUndo = undefined
    const [page] = this.closed.splice(index, 1)
    if (!restore) return this.changed()
    // The final tab from a removed group need not be the first one reopened.
    const group = page.lastGroup
    if (group && !this.tabGroups.some((g) => g.id === group.id)) {
      this.tabGroups.push({ ...group, name: uniqueGroupName(group.name, this.tabGroups) })
    }
    this.add(page.navigation ?? page.url, true, page.parent, page.pinned, page.muted, group?.id ?? '')
  }

  reopen() {
    if (this.closed.length) this.takeClosed(this.closed[0].id, true)
  }
  clearClosed(space: string) {
    const group = this.groups.get(space)
    if (group) {
      group.closed.length = 0
      group.cleanupUndo = undefined
    }
  }
  reset() {
    const previous = [...this.groups.values()].flatMap((group) => group.pages)
    for (const group of this.groups.values()) {
      group.split = null
      group.active = this.blank()
      group.pages = [group.active]
      group.tabGroups = []
      forgetLayout(group)
      group.closed = []
    }
    this.changed()
    for (const page of previous) page.view?.webContents.close()
    this.focus()
  }
  destroy() {
    for (const group of this.groups.values()) for (const page of group.pages) page.view?.webContents.close()
  }

  pageRevision(page: Page) {
    return this.sleeper.revision(page)
  }

  find(query: string, next?: boolean, matchCase = false) {
    const wc = this.contents
    const again =
      next !== undefined &&
      this.findTicket !== undefined &&
      query === this.findOptions.query &&
      matchCase === this.findOptions.matchCase
    this.findOptions = { query, matchCase }
    this.findTicket = undefined
    if (!again) this.matches = ''
    if (!wc || wc.isDestroyed()) return
    if (!query) {
      wc.stopFindInPage('clearSelection')
      return
    }
    this.findTicket = wc.findInPage(query, { forward: next !== false, findNext: !again, matchCase })
  }

  zoom(step: number) {
    const wc = this.contents
    if (!wc || this.active.home) return
    this.environment().sites.zoom(this.active, step)
    this.changed()
  }

  get siteRevision() {
    return this.sleeper.revision(this.active)
  }

  refreshSiteSettings(request: SiteRequest) {
    const { sites } = this.environment()
    for (const group of this.groups.values()) {
      if ((group.meta.id === 'private') !== this.privateMode) continue
      for (const page of group.pages) {
        const previous = !!page.siteAwake
        sites.refresh(page, request)
        if (previous !== !!page.siteAwake) this.sleeper.touch(page)
      }
    }
  }

  async readArticle(isCurrent: () => boolean): Promise<Article | undefined> {
    const page = this.active
    const wc = this.contents
    const url = page.url
    if (!wc || page.home || page.error || !webURL(url)) return
    // F9 can arrive between committing a URL and the new document becoming readable.
    if (wc.isLoadingMainFrame() || !wc.getURL()) {
      await new Promise<void>((resolve) => {
        const ready = () => {
          clearTimeout(timer)
          wc.off('dom-ready', ready)
          wc.off('did-stop-loading', ready)
          wc.off('destroyed', ready)
          resolve()
        }
        const timer = setTimeout(ready, 6000)
        wc.once('dom-ready', ready)
        wc.once('did-stop-loading', ready)
        wc.once('destroyed', ready)
      })
    }
    if (
      !isCurrent() ||
      wc.isDestroyed() ||
      page.home ||
      page.error ||
      page.url !== url ||
      wc.getURL() !== url
    )
      return
    const frame = wc.mainFrame
    const token = randomUUID()
    return new Promise((resolve) => {
      const done = (value?: Article) => {
        clearTimeout(timer)
        ipcMain.removeListener('reader-result', receive)
        resolve(value)
      }
      const receive = (event: Electron.IpcMainEvent, key: string, value: unknown) => {
        if (key !== token || event.sender !== wc || event.senderFrame !== frame) return
        if (page !== this.active || page.home || page.url !== url || wc.isDestroyed() || wc.getURL() !== url)
          return done()
        done(articleFrom(value, url))
      }
      const timer = setTimeout(() => done(), 7000)
      ipcMain.on('reader-result', receive)
      try {
        frame.send('reader-extract', token, url)
      } catch {
        done()
      }
    })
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
