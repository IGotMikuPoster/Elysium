import { randomUUID } from 'node:crypto'
import type { Shelf } from './shelf.ts'
import type { Page } from './tabs.ts'
import { webURL, type Tab } from './shared.ts'
import { isRecoveryAction } from './recovery-model.ts'

export type RecoveryCopy = { id: string; book: string; failure: string; url: string }
type Entry = {
  id: string
  failure: string
  url: string
  privateMode: boolean
  loading: boolean
  book?: { id: string; title: string; time: number }
}

// An error can be hidden behind another panel, replaced by a second failure at
// the very same URL, or share a window with a working split pane. Give each
// visible instance its own actions, scoped to the original page object.
export class PageRecovery {
  private entries = new Map<Page, Entry>()
  private shelf: Pick<Shelf, 'find'> | null
  private changed: () => void

  constructor(shelf: Pick<Shelf, 'find'> | null, changed: () => void) {
    this.shelf = shelf
    this.changed = changed
  }

  private current(page: Page) {
    const entry = this.entries.get(page)
    return entry && page.error && !page.home && entry.failure === page.failure && entry.url === page.url
      ? entry
      : undefined
  }

  sync(visible: readonly Page[], privateMode: boolean) {
    for (const [page, entry] of this.entries)
      if (!visible.includes(page) || !this.current(page) || entry.privateMode !== privateMode)
        this.entries.delete(page)
    for (const page of visible) {
      if (!page.error || !page.failure || page.home) continue
      const loading = this.loading(page)
      const current = this.entries.get(page)
      if (current) {
        // A queued click on Retry cannot cancel an in-flight load, and a
        // late Stop cannot restart it. Keep the saved label stable throughout.
        if (current.loading !== loading) {
          current.id = randomUUID()
          current.loading = loading
        }
        continue
      }
      if (!webURL(page.url)) continue
      const entry: Entry = { id: randomUUID(), failure: page.failure, url: page.url, privateMode, loading }
      this.entries.set(page, entry)
      if (privateMode || !this.shelf) continue
      void this.shelf
        .find(entry.url)
        .then((book) => {
          if (!book || book.url !== entry.url || this.current(page) !== entry) return
          const { id, title, time } = book
          entry.book = { id, title, time }
          this.changed()
        })
        .catch(() => {
          // Offline storage may be unavailable. The page can still be retried.
        })
    }
  }

  private loading(page: Page) {
    const wc = page.view?.webContents
    return !!wc && !wc.isDestroyed() && wc.isLoadingMainFrame()
  }

  private back(page: Page) {
    const wc = page.view?.webContents
    return !!wc && !wc.isDestroyed() && wc.navigationHistory.canGoBack()
  }

  snapshot(page: Page): Tab['recovery'] {
    const entry = this.current(page)
    if (!entry) return
    const saved = entry.book && { title: entry.book.title, time: entry.book.time }
    return { id: entry.id, back: this.back(page), saved }
  }

  resolve(page: Page, id: unknown, action: unknown) {
    const entry = this.current(page)
    if (!entry || entry.id !== id || !isRecoveryAction(action)) return
    if (entry.loading !== (action === 'stop') || entry.loading !== this.loading(page)) return
    if (action === 'back' && !this.back(page)) return
    if (action === 'offline') {
      if (entry.privateMode || !entry.book) return
      const copy: RecoveryCopy = { id: entry.id, book: entry.book.id, failure: entry.failure, url: entry.url }
      return { action, copy } as const
    }
    return { action } as const
  }
}
