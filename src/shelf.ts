import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from './store.ts'
import { articleFrom } from './reading.ts'
import {
  highlightColors,
  highlightPageSize,
  type Article,
  type SavedArticle,
  type Highlight,
  type HighlightChange,
  type ReadingRequest,
  type ReadingResult,
  type HighlightHit,
} from './shared.ts'
import { highlightSearchText, changeHighlights, highlightQuote, readHighlights } from './highlights.ts'
import type { Protector } from './vault.ts'

const stale = { error: 'Reopen the article before editing its highlights.' }

export function sameArticle(saved: Article, current: Article) {
  return (
    saved.url === current.url &&
    saved.blocks.length === current.blocks.length &&
    saved.blocks.every(
      (block, i) =>
        block.parts.map((part) => part.text).join('') ===
        current.blocks[i].parts.map((part) => part.text).join(''),
    )
  )
}

function summary(id: string, article: Article, time: number, progress: number, count = 0): SavedArticle {
  const { title, url, words } = article
  return { id, title, url, words, time, progress, ...(count ? { highlightCount: count } : {}) }
}

// Each explicit save has its own protected file. The index exists only in memory.
export class Shelf {
  private folder: string
  private protector: Protector
  private books = new Map<string, SavedArticle>()
  private pending = new Set<string>()
  private unreadable = 0
  private indexed = false
  private timer?: NodeJS.Timeout
  private queue: Promise<void> = Promise.resolve()
  private report: () => void
  constructor(dir: string, protector: Protector, report: () => void) {
    this.folder = join(dir, 'reading')
    this.protector = protector
    this.report = report
  }
  private async read(id: string) {
    const file = await readFile(join(this.folder, id + '.article'))
    const data = JSON.parse(await this.protector.unprotect(file))
    const article = articleFrom(data?.article)
    if (
      !(
        (data?.version === 1 && data.highlights === undefined) ||
        (data?.version === 2 && Array.isArray(data.highlights))
      ) ||
      !article ||
      !Number.isSafeInteger(data.time) ||
      data.time <= 0 ||
      !Number.isFinite(data.progress) ||
      data.progress < 0 ||
      data.progress > 1
    )
      throw new Error('Invalid saved article')
    const highlights = readHighlights(article, data.highlights)
    if (!highlights) throw new Error('Invalid saved highlights')
    return { article, highlights, book: summary(id, article, data.time, data.progress, highlights.length) }
  }
  private async write(
    book: SavedArticle,
    article: Article,
    highlights: Highlight[] = [],
    valid = () => true,
  ) {
    const { id, time, progress } = book
    const data = highlights.length
      ? { version: 2, time, progress, article, highlights }
      : { version: 1, time, progress, article }
    const bytes = await this.protector.protect(JSON.stringify(data))
    if (!valid()) return false
    writeAtomic(join(this.folder, id + '.article'), bytes)
    return true
  }
  private async index() {
    if (this.indexed) return
    await mkdir(this.folder, { recursive: true })
    const files = await readdir(this.folder, { withFileTypes: true })
    for (const entry of files) {
      if (!entry.isFile() || !/^([a-f0-9-]{36})\.article$/.test(entry.name)) continue
      const id = entry.name.slice(0, -8)
      try {
        const { book } = await this.read(id)
        this.books.set(id, book)
      } catch {
        this.unreadable++
      }
    }
    this.indexed = true
  }
  private serial<T>(task: () => Promise<T>) {
    const result = this.queue.then(async () => {
      await this.index()
      return task()
    })
    this.queue = result.then(
      () => {},
      () => {},
    )
    return result
  }
  private byURL(url: string) {
    return [...this.books.values()].find((book) => book.url === url)
  }
  find(url: string) {
    return this.serial(async () => this.byURL(url))
  }
  list() {
    return this.serial(async () => ({
      list: [...this.books.values()].sort((a, b) => b.time - a.time),
      unreadable: this.unreadable,
    }))
  }
  open(id: string) {
    return this.serial(async () => {
      const book = this.books.get(id)
      if (!book) throw new Error('No such article')
      const { article, highlights } = await this.read(id)
      return { book: this.books.get(id)!, article, ...(highlights.length ? { highlights } : {}) }
    })
  }
  // Use one protected write for the first highlight and its article. Edits always
  // start with the on-disk snapshot, so progress writes and other notes survive.
  annotate(
    article: Article,
    id: string | undefined,
    progress: number,
    change: HighlightChange,
    valid: () => boolean,
  ): Promise<ReadingResult> {
    return this.serial(async () => {
      if (!valid() || !Number.isFinite(progress) || progress < 0 || progress > 1 || !change) return stale
      const book = id ? this.books.get(id) : undefined
      if (id ? !book || book.url !== article.url : !!this.byURL(article.url) || change.type !== 'add')
        return stale
      const saved = book ? await this.read(book.id) : { article, highlights: [] }
      if (!valid() || !sameArticle(saved.article, article)) return stale
      const selected = change.type === 'add' ? randomUUID() : change.id
      const next = changeHighlights(saved.article, saved.highlights, change, selected)
      if ('error' in next) return next
      const { highlights } = next
      const before = book && this.books.get(book.id)
      let update = summary(
        book?.id ?? randomUUID(),
        saved.article,
        book?.time ?? Date.now(),
        before?.progress ?? progress,
        highlights.length,
      )
      if (!(await this.write(update, saved.article, highlights, valid))) return stale
      const latest = this.books.get(update.id)
      if (latest && latest !== before) update = { ...update, progress: latest.progress }
      else this.pending.delete(update.id)
      this.books.set(update.id, update)
      return { book: update, highlights, selected: change.type === 'delete' ? undefined : selected }
    })
  }
  search(
    request: Extract<ReadingRequest, { type: 'highlights' }>,
    valid: () => boolean,
  ): Promise<ReadingResult> {
    return this.serial(async () => {
      const { query, color, offset } = request
      if (
        typeof query !== 'string' ||
        query.length > 160 ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset % highlightPageSize ||
        (color !== undefined && !highlightColors.includes(color))
      )
        return { error: 'Choose a valid highlight filter.' }
      const needle = highlightSearchText(query)
      const rows: HighlightHit[] = []
      let total = 0,
        unavailable = 0
      // Only open articles that have highlights. Keep one page of search results
      // in memory and stop a superseded query between files.
      const books = [...this.books.values()]
        .filter((book) => book.highlightCount)
        .sort((a, b) => b.time - a.time)
      for (const book of books) {
        if (!valid()) return {}
        try {
          const { article, highlights } = await this.read(book.id)
          const matches =
            !needle || highlightSearchText(book.title + ' ' + new URL(book.url).hostname).includes(needle)
          for (const mark of highlights) {
            if (color && color !== mark.color) continue
            const quote = highlightQuote(article, mark)
            if (
              !matches &&
              !highlightSearchText(quote).includes(needle) &&
              !highlightSearchText(mark.note).includes(needle)
            )
              continue
            if (total++ >= offset && rows.length < highlightPageSize)
              rows.push({ id: mark.id, bookId: book.id, quote, note: mark.note, color: mark.color })
          }
        } catch {
          unavailable++
        }
      }
      return valid() ? { matches: { rows, total, offset, unavailable } } : {}
    })
  }
  save(article: Article, progress: number, valid = () => true) {
    return this.serial(async () => {
      if (!Number.isFinite(progress) || progress < 0 || progress > 1)
        throw new Error('Invalid reading position')
      const existing = this.byURL(article.url)
      if (existing) return existing
      const book = summary(randomUUID(), article, Date.now(), progress)
      if (!(await this.write(book, article, [], valid))) throw new Error('Closed reader')
      this.books.set(book.id, book)
      return book
    })
  }
  remove(id: string, valid = () => true) {
    return this.serial(async () => {
      if (!valid() || !this.books.has(id)) return
      await unlink(join(this.folder, id + '.article'))
      this.books.delete(id)
      this.pending.delete(id)
    })
  }
  position(id: string, value: number) {
    const book = this.books.get(id)
    if (!book || !Number.isFinite(value) || value < 0 || value > 1 || value === book.progress) return
    this.books.set(id, { ...book, progress: value })
    this.pending.add(id)
    // Debounce large article writes during continuous scrolling. Normal close also drains this queue.
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      void this.flush().catch(this.report)
    }, 1200)
    this.timer.unref()
  }
  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.pending.size) return this.queue
    return this.serial(async () => {
      let failure: unknown
      for (const id of [...this.pending]) {
        const book = this.books.get(id)
        if (!book) continue
        try {
          const { article, highlights } = await this.read(id)
          await this.write(book, article, highlights)
          if (this.books.get(id) === book) this.pending.delete(id)
        } catch (error) {
          failure = error
        }
      }
      if (failure) throw failure
    })
  }
}
