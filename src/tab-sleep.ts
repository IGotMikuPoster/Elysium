import type { DownloadItem, WebContents } from 'electron'
import { dueForSleep, memoryRow, navigationSnapshot } from './memory-model.ts'
import type { MemoryResult, MemoryRow, SleepTarget } from './shared.ts'
import type { Page, SpaceState } from './tabs.ts'

type Snapshot = {
  history: NonNullable<ReturnType<typeof navigationSnapshot>>
  x: number
  y: number
}
class Activity {
  revision = 0
  lastActive = Date.now()
  downloads = 0
  playing = false
  edited = false
  keepAwake = false
  checking = false
  closing = false
  saved?: Snapshot
  restoring?: string
}

// Scope activity to the tab, including when moved between Spaces. Never serialize it.
export class TabSleep {
  private activity = new WeakMap<Page, Activity>()
  private visible = new Set<Page>()
  private changed: () => void
  private pending = false

  constructor(changed: () => void) {
    // A batch can release several views in one tick. Send one coherent snapshot per tick.
    this.changed = () => {
      if (this.pending) return
      this.pending = true
      setImmediate(() => {
        this.pending = false
        changed()
      })
    }
  }

  private info(page: Page) {
    let info = this.activity.get(page)
    if (!info) {
      info = new Activity()
      this.activity.set(page, info)
    }
    return info
  }

  // Duplicating or reopening a sleeping tab should leave the source asleep.
  savedHistory(page: Page) {
    return this.activity.get(page)?.saved?.history
  }

  revision(page: Page) {
    return this.info(page).revision
  }

  isPlaying(page: Page) {
    return this.activity.get(page)?.playing ?? false
  }

  touch(page: Page) {
    this.info(page).lastActive = Date.now()
  }

  foreground(group: SpaceState) {
    // A browser panel temporarily detaches the native views. It doesn't make their tabs idle.
    const next = new Set([group.active])
    if (group.split) for (const page of group.pages) if (group.split.ids.includes(page.id)) next.add(page)
    for (const page of this.visible) if (!next.has(page)) this.touch(page)
    this.visible = next
  }

  watch(page: Page, wc: WebContents) {
    const info = this.info(page)
    const protect = () => {
      if (info.edited) return
      info.edited = true
      this.changed()
    }
    wc.ipc.on('document-edited', (event) => {
      if (!wc.isDestroyed() && event.senderFrame === wc.mainFrame) protect()
    })
    // Subframes don't run our preload. Conservatively protect keyboard interaction there.
    wc.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && wc.focusedFrame && wc.focusedFrame !== wc.mainFrame) protect()
    })
    wc.on('did-navigate-in-page', (_event, _url, main) => {
      if (main) {
        info.revision++
        this.touch(page)
      }
    })
    wc.on('did-navigate', () => {
      info.revision++
      info.playing = info.edited = false
      this.touch(page)
    })
    wc.on('did-stop-loading', () => this.touch(page))
    wc.on('media-started-playing', () => {
      info.playing = true
      this.changed()
    })
    wc.on('media-paused', () => {
      info.playing = false
      this.touch(page)
      this.changed()
    })
    wc.on('audio-state-changed', () => this.touch(page))
  }

  download(page: Page, item: DownloadItem) {
    const info = this.info(page)
    info.downloads++
    item.once('done', () => {
      info.downloads--
      this.touch(page)
      this.changed()
    })
  }

  row(group: SpaceState, page: Page, now = Date.now()): MemoryRow & SleepTarget {
    const info = this.info(page)
    const wc = page.view?.webContents
    const live = wc && !wc.isDestroyed() ? wc : undefined
    return {
      revision: info.revision,
      ...memoryRow(
        {
          id: page.id,
          url: page.url,
          lastActive: info.lastActive,
          home: page.home,
          parked: !page.home && !page.view,
          active: group.active === page,
          split: !!group.split?.ids.includes(page.id),
          pinned: page.pinned,
          siteAwake: page.siteAwake,
          keepAwake: info.keepAwake,
          playing: info.playing || !!live?.isCurrentlyAudible(),
          download: info.downloads > 0,
          edited: info.edited,
          loading: !!live?.isLoading(),
          unavailable: !live || !!page.error,
          closing: info.closing,
        },
        now,
      ),
    }
  }

  keep(page: Page | undefined, value: boolean): MemoryResult {
    if (!page?.view || page.home || this.info(page).closing || typeof value !== 'boolean')
      return { error: 'This tab is no longer available.' }
    this.info(page).keepAwake = value
    this.touch(page)
    this.changed()
    return {}
  }

  async batch(
    group: SpaceState,
    pages: Page[],
    automatic: boolean,
    valid: (page: Page) => boolean,
    released?: (page: Page) => void,
  ) {
    let slept = 0
    const minutes = group.meta.sleepMinutes ?? 0
    const eligible = (page: Page) => {
      if (!valid(page) || !group.pages.includes(page)) return false
      const row = this.row(group, page)
      return automatic
        ? group.meta.sleepMinutes === minutes && dueForSleep(row, minutes)
        : row.status === 'ready'
    }
    const queue = pages.filter(eligible)
    const worker = async () => {
      while (queue.length) {
        const page = queue.pop()!
        if (eligible(page) && (await this.sleep(page, () => eligible(page)))) {
          slept++
          released?.(page)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, worker))
    return slept
  }

  private async sleep(page: Page, eligible: () => boolean): Promise<boolean> {
    const info = this.info(page)
    const view = page.view
    if (!view || info.checking || info.closing) return false
    const wc = view.webContents
    const url = page.url
    const revision = info.revision
    info.checking = true
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      // Only read viewport coordinates. Bound the wait for unresponsive background pages.
      const offset = await Promise.race([
        wc.executeJavaScriptInIsolatedWorld(439, [{ code: '[window.scrollX, window.scrollY]' }]),
        new Promise<undefined>((resolve) => {
          timeout = setTimeout(() => resolve(undefined), 1500)
        }),
      ])
      if (
        !Array.isArray(offset) ||
        offset.length !== 2 ||
        !offset.every(Number.isFinite) ||
        info.revision !== revision ||
        page.view !== view ||
        wc.isDestroyed() ||
        page.url !== url ||
        wc.getURL() !== url ||
        !eligible()
      )
        return false
      const nav = wc.navigationHistory
      const history = navigationSnapshot(nav.getAllEntries(), nav.getActiveIndex(), url)
      if (!history) return false
      const snapshot = { history, x: offset[0], y: offset[1] }
      return await new Promise<boolean>((resolve) => {
        info.closing = true
        this.changed()
        const finish = (released: boolean) => {
          clearTimeout(deadline)
          wc.removeListener('will-prevent-unload', refused)
          info.closing = false
          this.changed()
          resolve(released)
        }
        const closed = () => {
          if (page.view === view) {
            page.view = undefined
            info.saved = info.revision === revision && page.url === url ? snapshot : undefined
          }
          finish(true)
        }
        const refused = () => {
          wc.removeListener('destroyed', closed)
          info.edited = true
          finish(false)
        }
        // A slow beforeunload must not block the rest of the batch. Keep the pending
        // state and both listeners until Chromium actually refuses or closes the view.
        const deadline = setTimeout(() => resolve(false), 4000)
        wc.once('destroyed', closed)
        wc.once('will-prevent-unload', refused)
        try {
          wc.close({ waitForBeforeUnload: true })
        } catch {
          refused()
        }
      })
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
      info.checking = false
    }
  }

  isWake(page: Page, url: string) {
    const info = this.info(page)
    const match = info.restoring === url
    info.restoring = undefined
    return match
  }

  async wake(page: Page, wc: WebContents) {
    const info = this.info(page)
    const saved = info.saved
    info.saved = undefined
    const url = page.url
    if (!saved) return wc.loadURL(url)
    info.restoring = url
    try {
      await wc.navigationHistory.restore(saved.history)
      if ((saved.x || saved.y) && !wc.isDestroyed() && wc.getURL() === url) {
        await wc.executeJavaScriptInIsolatedWorld(439, [
          { code: 'window.scrollTo({behavior:"instant",left:' + saved.x + ',top:' + saved.y + '})' },
        ])
      }
    } catch {
      // A failed navigation has its own error page. Only fall back if nothing started.
      if (!wc.isDestroyed() && !wc.getURL() && !wc.isLoading() && !page.error) await wc.loadURL(url)
    } finally {
      info.restoring = undefined
    }
  }
}
