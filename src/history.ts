import { randomUUID } from 'node:crypto'
import { HistoryStore } from './history-store.ts'
import { historyDay, maxVisits, pruneVisits, recordVisit } from './history-model.ts'
import type { HistoryDays, HistoryRequest, HistoryResult, Visit } from './shared.ts'
import type { Protector } from './vault.ts'

type Journal = {
  visits: Visit[]
  days: HistoryDays
  paused: boolean
  problem: string
  undo?: Visit[]
  changing?: Promise<HistoryResult>
}

function empty(): Journal {
  return { visits: [], days: 0, paused: false, problem: '' }
}

const unreadable =
  'Saved history could not be read. New visits stay in memory. Restart to retry, or discard the saved copy.'
const saveError = 'Could not save this change. The previous history file may still be on disk.'
const deletionError = 'Could not delete the saved history file. Check access to your profile and try again.'

export class BrowsingHistory {
  private books = new Map<string, Journal>()
  private handles = new WeakMap<Visit, { id: string; time: number }>()
  private store: HistoryStore
  private protected: boolean
  private closing = false
  private day = historyDay(Date.now())

  constructor(dir: string, protector: Protector | null, report: (text: string) => void) {
    this.store = new HistoryStore(dir, protector, report)
    this.protected = !!protector
  }

  async load(spaces: readonly { id: string }[]) {
    for (const { id } of spaces) {
      if (id === 'private') continue
      const book = this.book(id)
      try {
        const { days, visits } = await this.store.load(id)
        book.days = days
        book.visits = visits
      } catch {
        book.paused = true
        book.problem = unreadable
      }
    }
  }

  private book(id: string) {
    let entry = this.books.get(id)
    if (!entry) {
      entry = empty()
      this.books.set(id, entry)
    }
    return entry
  }
  snapshot(id: string) {
    const book = id === 'private' ? empty() : this.book(id)
    return {
      history: book.visits,
      historyDays: book.days,
      historyAvailable: this.protected && id !== 'private' && !book.paused,
      historyProblem: book.problem,
      historyPaused: book.paused,
      historyUndo: !!book.undo,
    }
  }

  private saveLater(id: string, book: Journal) {
    if (book.days && !book.changing && !book.paused) this.store.schedule(id, book.days, book.visits)
  }

  visit(id: string, url: string, title: string) {
    if (this.closing || id === 'private') return
    const book = this.book(id)
    const time = Date.now()
    const visits = recordVisit(book.visits, { id: randomUUID(), url, title, time, count: 1 }, book.days)
    if (visits === book.visits) return
    book.visits = visits
    book.undo = undefined
    this.saveLater(id, book)
    const row = visits.find((v) => v.time === time && v.url === url)
    if (!row) return
    const handle = { id: row.id, time }
    this.handles.set(row, handle)
    return handle
  }

  // A page can change its title after another tab revisits the same address.
  retitle(id: string, visit: { id: string; time: number }, title: string) {
    if (this.closing || id === 'private') return
    const book = this.books.get(id)
    const next = title.trim().slice(0, 256)
    if (!book || !next) return
    const index = book.visits.findIndex((row) => this.handles.get(row) === visit)
    if (index < 0 || book.visits[index].title === next) return
    const row = { ...book.visits[index], title: next }
    this.handles.set(row, visit)
    book.visits = pruneVisits(book.visits.with(index, row), book.days, Date.now())
    this.saveLater(id, book)
  }

  // Check again on wake and on window focus, even if the previous day ended during sleep.
  refresh(now = Date.now()) {
    const day = historyDay(now)
    if (day === this.day) return false
    this.day = day
    for (const [id, book] of this.books) {
      const current = pruneVisits(book.visits, book.days, now)
      book.undo = undefined
      if (current === book.visits) continue
      book.visits = current
      this.saveLater(id, book)
    }
    return true
  }

  dismiss() {
    for (const book of this.books.values()) book.undo = undefined
  }
  drop(id: string) {
    if (id === 'private') return true
    if (!this.store.forget(id)) return false
    this.books.delete(id)
    return true
  }
  clearAll() {
    this.books.clear()
    return this.store.forgetAll()
  }

  async edit(id: string, request: HistoryRequest): Promise<HistoryResult> {
    if (this.closing || id === 'private' || !request) return { error: 'History is unavailable.' }
    const book = this.book(id)
    if (book.changing) return { error: 'Wait for the current change to finish.' }
    const pending = this.apply(id, book, request)
    book.changing = pending
    try {
      return await pending
    } finally {
      book.changing = undefined
    }
  }

  private async apply(id: string, book: Journal, request: HistoryRequest): Promise<HistoryResult> {
    const now = Date.now()
    if (request.type === 'setDays') {
      const { days } = request
      if (!this.protected || book.paused || ![0, 7, 30, 90].includes(days) || book.days === days)
        return { error: 'Choose an available history setting.' }
      if (!days) {
        if (!this.store.forget(id)) return { error: deletionError }
        Object.assign(book, empty(), { undo: undefined })
        return { message: 'History cleared. Future visits stay in this session.' }
      }
      const before = book.visits
      const next = pruneVisits(before, days, now)
      const saved = await this.store.flush(id, days, next)
      if (this.books.get(id) !== book) return {}
      if (saved) {
        book.days = days
        book.problem = ''
        book.undo = undefined
        book.visits = pruneVisits(book.visits === before ? next : book.visits, days, Date.now())
      }
      // Preserve navigations that arrived while Windows was protecting the snapshot.
      if (book.days && book.visits !== (saved ? next : before))
        this.store.schedule(id, book.days, book.visits)
      return saved ? {} : { error: saveError }
    }

    if (request.type === 'discard' && book.paused) {
      if (!this.store.forget(id)) return { error: deletionError }
      book.paused = false
      book.problem = ''
      return { message: 'Unreadable copy discarded.' }
    }

    if (request.type === 'clear') {
      if (book.days && !this.store.forget(id)) return { error: deletionError }
      book.visits = []
      book.undo = undefined
    } else if (request.type === 'remove' && Array.isArray(request.ids) && request.ids.length <= maxVisits) {
      const ids = new Set(request.ids)
      const remaining = book.visits.filter((row) => !ids.has(row.id))
      if (remaining.length === book.visits.length) return { error: 'Those visits are no longer in history.' }
      book.undo = book.visits
      book.visits = remaining
    } else if (request.type === 'undo' && book.undo) {
      // Keep ordering for equal timestamps, including after live title updates.
      const current = new Map(book.visits.map((row) => [row.id, row]))
      book.visits = pruneVisits(
        book.undo.map((row) => current.get(row.id) ?? row),
        book.days,
        now,
      )
      book.undo = undefined
    } else return { error: 'This history change is unavailable.' }

    if (book.days) {
      const snapshot = book.visits
      const saved = await this.store.flush(id, book.days, snapshot)
      if (this.books.get(id) !== book) return {}
      if (!saved && request.type === 'clear') {
        book.days = 0
        return { message: 'History cleared. Could not restore saving. New visits stay in this session.' }
      }
      book.problem = saved ? '' : saveError
      if (book.days && book.visits !== snapshot) this.store.schedule(id, book.days, book.visits)
    }
    return {}
  }

  async close() {
    this.closing = true
    await Promise.all([...this.books.values()].map((book) => book.changing))
    await Promise.all(
      [...this.books].map(([id, book]) =>
        book.days && !book.paused ? this.store.flush(id, book.days, book.visits) : undefined,
      ),
    )
  }
}
