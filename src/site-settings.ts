import { PageIcons } from './page-icons.ts'
import type { SiteBadge } from './badge-model.ts'
import type { WebContents } from 'electron'
import type { Page } from './tabs.ts'
import { siteHost, zoomLevels, type SitePreferences, type SiteRequest, type SiteRule } from './site-model.ts'

const reducedMotion = `
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
  }
`

type Overrides = { host?: string; zoom?: number; unmuted?: boolean }
type Sheet = { key?: string }

// An insertion can resolve after a navigation, a second toggle or the view closing.
// Each document owns its key. Never remove the sheet belonging to a later request.
class Motion {
  private sheets = new WeakMap<WebContents, Sheet>()

  apply(wc: WebContents, enabled: boolean) {
    const old = this.sheets.get(wc)
    if (!!old === enabled) return
    if (!enabled) {
      this.sheets.delete(wc)
      if (old?.key) void wc.removeInsertedCSS(old.key).catch(() => {})
      return
    }
    const sheet: Sheet = {}
    this.sheets.set(wc, sheet)
    void wc
      .insertCSS(reducedMotion, { cssOrigin: 'user' })
      .then((key) => {
        if (this.sheets.get(wc) === sheet) sheet.key = key
        else if (!wc.isDestroyed()) return wc.removeInsertedCSS(key)
      })
      .catch(() => {
        if (this.sheets.get(wc) === sheet) this.sheets.delete(wc)
      })
  }
}

// One instance for regular Spaces and a separate one per Private session.
// Keep overrides with the tab across sleep. Never copy them into saved sessions.
export class SiteSettings {
  private prefs: SitePreferences
  private rules = new Map<string, SiteRule>()
  private overrides = new WeakMap<Page, Overrides>()
  private motion = new Motion()
  private ready = new WeakSet<WebContents>()

  readonly icons: PageIcons
  badges: [string, SiteBadge][] = []

  constructor(prefs: SitePreferences & { webIcons: boolean }) {
    this.icons = new PageIcons((host) => prefs.webIcons && !this.rules.get(host)?.badge)
    this.prefs = prefs
    this.rebuild()
  }

  rebuild() {
    this.rules = new Map(this.prefs.siteRules.map((rule) => [rule.host, rule]))
    this.badges = []
    for (const { host, badge } of this.prefs.siteRules) if (badge) this.badges.push([host, badge])
    this.icons.refresh()
  }

  private local(page: Page) {
    let local = this.overrides.get(page)
    if (!local) {
      local = { host: siteHost(page.url) }
      this.overrides.set(page, local)
    }
    return local
  }

  private settings(page: Page) {
    const local = this.local(page)
    const rule = this.rules.get(local.host ?? '')
    const saved = rule?.zoom ?? this.prefs.defaultZoom
    return { local, rule, saved }
  }

  status(page: Page) {
    const { local, rule, saved } = this.settings(page)
    return {
      muted: page.muted || (!!rule?.muted && !local.unmuted),
      zoom: local.zoom ?? saved,
      temporaryZoom: local.zoom !== undefined,
      siteAwake: !!rule?.awake,
    }
  }

  private apply(page: Page) {
    const status = this.status(page)
    page.siteAwake = status.siteAwake
    const wc = page.view?.webContents
    if (!wc || wc.isDestroyed()) return
    if (wc.isAudioMuted() !== status.muted) wc.setAudioMuted(status.muted)
    if (Math.round(wc.getZoomFactor() * 100) !== status.zoom) wc.setZoomFactor(status.zoom / 100)
    if (this.ready.has(wc)) this.motion.apply(wc, !!this.settings(page).rule?.motion)
  }

  attach(page: Page, wc: WebContents, changed: () => void) {
    const applyHost = (url: string) => {
      const host = siteHost(url)
      if (host !== this.local(page).host) this.overrides.set(page, { host })
      this.apply(page)
    }
    // A blank tab may already have a snapshot. Apply the first destination before loading it.
    applyHost(page.url)
    wc.on('did-navigate', (_event, url) => {
      this.ready.delete(wc)
      this.motion.apply(wc, false)
      applyHost(url)
    })
    wc.on('dom-ready', () => {
      this.ready.add(wc)
      this.apply(page)
    })
    wc.on('did-stop-loading', () => this.apply(page))
    wc.on('zoom-changed', (event, direction) => {
      event.preventDefault()
      this.zoom(page, direction === 'in' ? 1 : -1)
      changed()
    })
  }

  zoom(page: Page, step: number) {
    const { local, saved } = this.settings(page)
    const current = local.zoom ?? saved
    const next =
      step === 0
        ? saved
        : step > 0
          ? zoomLevels.find((z) => z > current)
          : zoomLevels.findLast((z) => z < current)
    if (next === undefined) return
    local.zoom = next === saved ? undefined : next
    this.apply(page)
  }

  toggleMute(page: Page) {
    const { local, rule } = this.settings(page)
    if (rule?.muted) {
      local.unmuted = this.status(page).muted
      page.muted = false
    } else page.muted = !page.muted
    this.apply(page)
  }

  refresh(page: Page, request: SiteRequest) {
    const { local, rule } = this.settings(page)
    if (request.type === 'defaultZoom') {
      if (rule?.zoom) return
      local.zoom = undefined
    } else {
      if (request.host !== local.host) return
      if (request.type === 'zoom' || request.type === 'reset') local.zoom = undefined
      if (request.type === 'reset' || (request.type === 'set' && request.key === 'muted'))
        local.unmuted = undefined
    }
    this.apply(page)
  }
}
