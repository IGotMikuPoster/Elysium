import { randomUUID } from 'node:crypto'
import type { WebContents, WebFrameMain } from 'electron'
import { acrossQuery, acrossTextLimit, matchAcross } from './across-model.ts'
import { webURL, type AcrossHit, type AcrossRequest, type AcrossResult, type FindOptions } from './shared.ts'
import type { Page, Tabs } from './tabs.ts'

type Source = { page: Page; revision: number; url: string; contents?: WebContents; frame?: WebFrameMain }
type Sample = { text: string; truncated: boolean }
const expired = { error: 'The pages changed. Run the search again.' }
const maxCachedChars = 8_000_000

function sourceFor(page: Page, revision: number): Source {
  const source: Source = { page, url: page.url, revision }
  const wc = page.view?.webContents
  if (
    !wc ||
    page.home ||
    page.error ||
    !webURL(page.url) ||
    wc.isDestroyed() ||
    wc.isCrashed() ||
    wc.isLoadingMainFrame() ||
    wc.getURL() !== page.url
  )
    return source
  return { ...source, contents: wc, frame: wc.mainFrame }
}

function sameDocument(a: Source, b: Source) {
  return (
    a.page === b.page &&
    a.url === b.url &&
    a.revision === b.revision &&
    a.contents === b.contents &&
    a.frame === b.frame
  )
}

function sample(source: Source, signal: AbortSignal): Promise<Sample | undefined> {
  const { contents: wc, frame, url } = source
  if (!wc || !frame || signal.aborted || wc.isDestroyed()) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const token = randomUUID()
    const channel = wc.ipc
    const done = (value?: Sample) => {
      clearTimeout(timer)
      channel.removeListener('across-response', receive)
      signal.removeEventListener('abort', cancel)
      wc.off('destroyed', cancel)
      resolve(value)
    }
    function cancel() {
      done()
    }
    function receive(event: Electron.IpcMainEvent, key: string, data?: Sample) {
      if (key !== token || event.sender !== wc || event.senderFrame !== frame) return
      if (
        !data ||
        typeof data.text !== 'string' ||
        data.text.length > acrossTextLimit ||
        typeof data.truncated !== 'boolean'
      )
        return done()
      done({ text: data.text, truncated: data.truncated })
    }
    const timer = setTimeout(cancel, 1800)
    signal.addEventListener('abort', cancel, { once: true })
    wc.once('destroyed', cancel)
    channel.on('across-response', receive)
    try {
      frame.send('across-sample', token, url)
    } catch {
      cancel()
    }
  })
}

// No persistent index. Reuse bounded samples only while the same panel and
// documents are alive. Newly typed queries supersede all earlier result keys.
export class AcrossSearch {
  readonly id = randomUUID()
  readonly space: string
  private initial: FindOptions
  private tabs: Tabs
  private revision = 0
  private sources: Source[] = []
  private cache = new Map<Source, Sample>()
  private cachedChars = 0
  private targets = new Map<string, Source>()
  private options?: FindOptions
  private pending?: AbortController
  private disposed = false

  constructor(tabs: Tabs, seed?: FindOptions) {
    this.tabs = tabs
    this.space = tabs.space.id
    this.initial = { query: acrossQuery(seed?.query), matchCase: !!seed?.matchCase }
  }

  private cancel(drop: boolean) {
    this.pending?.abort()
    this.pending = undefined
    this.targets.clear()
    this.options = undefined
    if (drop) {
      this.initial = { query: '', matchCase: false }
      this.cache.clear()
      this.cachedChars = 0
    }
  }

  dispose() {
    this.disposed = true
    this.cancel(true)
    this.sources = []
  }

  get state() {
    if (!this.current()) return
    const next: Source[] = []
    let changed = false
    const known = new Map(this.sources.map((s) => [s.page, s]))
    for (const page of this.tabs.pages) {
      if (page.home || !page.url) continue
      const previous = known.get(page)
      const now = sourceFor(page, this.tabs.pageRevision(page))
      const source = previous && sameDocument(previous, now) ? previous : now
      if (source !== this.sources[next.length]) changed = true
      next.push(source)
    }
    if (changed || next.length !== this.sources.length) {
      this.cancel(false)
      const live = new Set(next)
      for (const [old, data] of this.cache)
        if (!live.has(old)) {
          this.cache.delete(old)
          this.cachedChars -= data.text.length
        }
      this.revision++
      this.sources = next
    }
    return { id: this.id, revision: this.revision, ...this.initial }
  }

  private current() {
    return !this.disposed && this.space === this.tabs.space.id
  }

  private valid(source: Source) {
    const { page } = source
    return (
      this.current() &&
      this.tabs.get(page.id) === page &&
      sameDocument(source, sourceFor(page, this.tabs.pageRevision(page)))
    )
  }

  async run(
    request: AcrossRequest,
    open: (tab: number, options: FindOptions) => void,
  ): Promise<AcrossResult> {
    if (!this.current() || !request) return expired
    if (request.type === 'open') {
      const source = this.targets.get(request.key)
      const options = this.options
      if (!source || !options || !this.valid(source)) return expired
      open(source.page.id, options)
      return { opened: true }
    }
    if (request.type === 'cancel') {
      this.cancel(true)
      return {}
    }
    if (request.type !== 'search' || typeof request.matchCase !== 'boolean') return expired
    this.cancel(request.refresh === true)
    const query = acrossQuery(request.query)
    if (!query) {
      this.cancel(true)
      return { error: 'Enter up to 160 characters to search.' }
    }
    const { matchCase } = request
    this.pending = new AbortController()
    const { signal } = this.pending
    const sources = this.sources
    const results = new Map<Source, AcrossHit>()
    let searched = 0,
      truncated = 0,
      cursor = 0
    const worker = async () => {
      while (!signal.aborted && cursor < sources.length) {
        const source = sources[cursor++]
        if (!source.contents || !this.valid(source)) continue
        let data = this.cache.get(source)
        if (!data) {
          data = await sample(source, signal)
          if (signal.aborted || !data || !this.valid(source)) continue
          if (this.cachedChars + data.text.length <= maxCachedChars) {
            this.cache.set(source, data)
            this.cachedChars += data.text.length
          }
        }
        searched++
        if (data.truncated) truncated++
        const match = matchAcross(data.text, query, matchCase)
        if (match.count)
          results.set(source, { ...match, key: randomUUID(), tab: source.page.id, truncated: data.truncated })
        // Keep typing, cancellation and tab changes responsive on large Spaces.
        await new Promise<void>((resolve) => setImmediate(resolve))
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, sources.length) }, worker))
    if (signal.aborted || !this.current()) return expired
    this.options = { query, matchCase }
    const hits: AcrossHit[] = []
    for (const source of sources) {
      const hit = results.get(source)
      if (!hit || !this.valid(source)) continue
      this.targets.set(hit.key, source)
      hits.push(hit)
    }
    this.pending = undefined
    return { hits, searched, skipped: sources.length - searched, truncated }
  }
}
