import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from './store.ts'
import { articleFrom } from './reading.ts'
import type { Article, SavedArticle } from './shared.ts'
import type { Protector } from './vault.ts'

function summary(id: string, article: Article, time: number, progress: number): SavedArticle {
  const { title, url, words } = article
  return { id, title, url, words, time, progress }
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
      data?.version !== 1 ||
      !article ||
      !Number.isSafeInteger(data.time) ||
      data.time <= 0 ||
      !Number.isFinite(data.progress) ||
      data.progress < 0 ||
      data.progress > 1
    )
      throw new Error('Invalid saved article')
    return { article, book: summary(id, article, data.time, data.progress) }
  }
  private async write(book: SavedArticle, article: Article) {
    const { id, time, progress } = book
    const bytes = await this.protector.protect(JSON.stringify({ version: 1, time, progress, article }))
    writeAtomic(join(this.folder, id + '.article'), bytes)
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
      const { article } = await this.read(id)
      return { book, article }
    })
  }
  save(article: Article, progress: number) {
    return this.serial(async () => {
      if (!Number.isFinite(progress) || progress < 0 || progress > 1)
        throw new Error('Invalid reading position')
      const existing = this.byURL(article.url)
      if (existing) return existing
      const book = summary(randomUUID(), article, Date.now(), progress)
      await this.write(book, article)
      this.books.set(book.id, book)
      return book
    })
  }
  remove(id: string) {
    return this.serial(async () => {
      if (!this.books.has(id)) return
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
          const { article } = await this.read(id)
          await this.write(book, article)
          if (this.books.get(id) === book) this.pending.delete(id)
        } catch (error) {
          failure = error
        }
      }
      if (failure) throw failure
    })
  }
}
