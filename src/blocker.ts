import type { Session, WebContents } from 'electron'
import { FiltersEngine, Request, type ElectronRequestType } from '@ghostery/adblocker'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hideCSS } from './hide-model.ts'
import { webURL, type Preferences, type Protection } from './shared.ts'

export function matches(engine: FiltersEngine, url: string, sourceUrl: string, type: ElectronRequestType) {
  if (type === 'mainFrame' || !/^https?:|^wss?:/i.test(url)) return false
  return engine.match(Request.fromRawDetails({ url, sourceUrl, type })).match
}

type PageStats = {
  blocked: number
  hosts: Map<string, number>
  cssKey?: string
  revision: number
}

export class AdBlocker {
  private engine: FiltersEngine
  private info: Protection['rules']
  private pages = new Map<WebContents, PageStats>()
  private prefs: Preferences
  private changed: () => void
  private total = 0
  private timer?: NodeJS.Timeout

  constructor(session: Session, prefs: Preferences, changed: () => void) {
    this.prefs = prefs
    this.changed = changed
    this.engine = FiltersEngine.deserialize(new Uint8Array(readFileSync(join(__dirname, 'filters.bin'))))
    this.info = JSON.parse(readFileSync(join(__dirname, 'filter-info.json'), 'utf8'))
    // Electron keeps only the last onBeforeRequest listener. The top-level scheme
    // restriction must remain in force with the blocker switched off, too.
    session.webRequest.onBeforeRequest((request, done) => {
      if (request.resourceType === 'mainFrame') {
        done({ cancel: !webURL(request.url) })
        return
      }
      let cancel = false
      try {
        const owner = request.webContents
        const top = owner && !owner.isDestroyed() ? owner.getURL() : ''
        const source = webURL(request.initiatorOrigin ?? '')?.href || request.referrer || top
        if (this.enabled(top || source)) {
          cancel = matches(this.engine, request.url, source, request.resourceType)
          if (cancel) this.record(owner, request.url)
        }
      } catch {
        /* A destroyed frame must not interrupt unrelated requests. */
      }
      done({ cancel })
    })
  }

  private enabled(site: string) {
    const host = webURL(site)?.hostname
    return this.prefs.adBlock && !(host && this.prefs.allowedSites.includes(host))
  }

  private record(owner: WebContents | undefined, url: string) {
    this.total++
    const stats = owner && this.pages.get(owner)
    if (stats) {
      stats.blocked++
      const host = new URL(url).hostname
      if (stats.hosts.has(host) || stats.hosts.size < 50)
        stats.hosts.set(host, (stats.hosts.get(host) || 0) + 1)
    }
    if (!this.timer)
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.changed()
      }, 120)
  }

  attach(wc: WebContents) {
    const stats: PageStats = { blocked: 0, hosts: new Map(), revision: 0 }
    this.pages.set(wc, stats)
    wc.once('destroyed', () => this.pages.delete(wc))
    wc.on('did-navigate', () => {
      stats.revision++
      stats.cssKey = undefined
      stats.hosts.clear()
      stats.blocked = 0
    })
    wc.on('dom-ready', () => {
      void this.updateStyles(wc, stats)
    })
  }

  private async updateStyles(wc: WebContents, stats: PageStats) {
    const revision = ++stats.revision
    const previous = stats.cssKey
    stats.cssKey = undefined
    try {
      if (previous) await wc.removeInsertedCSS(previous).catch(() => {})
      if (wc.isDestroyed() || revision !== stats.revision) return
      const url = wc.getURL()
      if (!webURL(url) || !this.enabled(url)) return
      const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
      const { styles } = this.engine.getCosmeticsFilters({
        url,
        hostname,
        domain,
        getRulesFromDOM: false,
        getInjectionRules: false,
        getExtendedRules: false,
      })
      // Apply declarative hiding CSS only. Never run filter scripts or redirect a request.
      const bundled = styles && !/@import|url\s*\(/i.test(styles) ? styles : ''
      const host = new URL(url).hostname
      const personal = hideCSS(
        this.prefs.hiddenElements
          .filter((rule) => rule.enabled && rule.host === host)
          .map((rule) => rule.selector),
      )
      if (!bundled && !personal) return
      const key = await wc.insertCSS([personal, bundled].filter(Boolean).join('\n'), { cssOrigin: 'user' })
      if (wc.isDestroyed()) return
      if (stats.revision === revision) stats.cssKey = key
      else await wc.removeInsertedCSS(key)
    } catch {
      /* Navigation can replace the document before insertCSS resolves. */
    }
  }

  refresh() {
    for (const [wc, stats] of this.pages) void this.updateStyles(wc, stats)
  }

  resetCounts() {
    this.total = 0
    for (const stats of this.pages.values()) {
      stats.hosts.clear()
      stats.blocked = 0
    }
  }

  snapshot(wc?: WebContents, details = false): Protection {
    const stats = wc && this.pages.get(wc)
    return {
      total: this.total,
      blocked: stats?.blocked ?? 0,
      rules: this.info,
      hosts: details && stats ? [...stats.hosts].sort((a, b) => b[1] - a[1]).slice(0, 8) : [],
    }
  }
}
