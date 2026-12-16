import { lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { maxVisitChars, maxVisitCount, maxVisits, pruneVisits } from './history-model.ts'
import type { HistoryDays, Visit } from './shared.ts'
import { isLink, writeAtomic } from './store.ts'
import type { Protector } from './vault.ts'

type Snapshot = { days: HistoryDays; visits: Visit[] }
type Queue = { writes: Promise<boolean>; blocked: boolean; timer?: NodeJS.Timeout }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const filePattern = /^history-([a-z0-9-]{1,64})\.bin(?:\.([a-f0-9-]{36})\.tmp)?$/
// Allow room for Unicode, JSON escapes and the OS protection envelope.
const maxBytes = 16 * 1024 * 1024
const readError = 'Could not open saved history.'
const writeError = 'Could not save browsing history.'

function regular(space: string) {
  return typeof space === 'string' && space !== 'private' && /^[a-z0-9-]{1,64}$/.test(space)
}
function enabled(days: unknown) {
  return days === 7 || days === 30 || days === 90
}

// Project only the fields used for history. Never serialize additional tab data.
function snapshot(items: readonly Visit[], days: HistoryDays): Snapshot {
  if (!enabled(days) || !Array.isArray(items) || items.length > maxVisits) throw new Error(readError)
  let previous = 8.64e15 // Maximum valid JS Date.
  let chars = 0
  const ids = new Set<string>()
  const rows = items.map((item: Visit) => {
    if (!isLink(item)) throw new Error(readError)
    const { id, title, url, time, count } = item
    if (
      typeof id !== 'string' ||
      !uuid.test(id) ||
      ids.has(id) ||
      !Number.isSafeInteger(time) ||
      time <= 0 ||
      time > previous ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > maxVisitCount
    )
      throw new Error(readError)
    chars += id.length + title.length + url.length
    if (chars > maxVisitChars) throw new Error(readError)
    ids.add(id)
    previous = time
    return { id, title, url, time, count }
  })
  return { days, visits: pruneVisits(rows, days, Date.now()) }
}

export class HistoryStore {
  private dir: string
  private protector: Protector | null
  private report: (text: string) => void
  private spaces = new Map<string, Queue>()

  constructor(dir: string, protector: Protector | null, report: (text: string) => void) {
    this.dir = dir
    this.protector = protector
    this.report = report
  }

  private queue(space: string) {
    let entry = this.spaces.get(space)
    if (!entry) {
      entry = { writes: Promise.resolve(true), blocked: false }
      this.spaces.set(space, entry)
    }
    return entry
  }

  async load(space: string): Promise<Snapshot> {
    const empty: Snapshot = { days: 0, visits: [] }
    if (!regular(space)) return empty
    const queue = this.queue(space)
    const file = join(this.dir, 'history-' + space + '.bin')
    try {
      const info = lstatSync(file, { throwIfNoEntry: false })
      if (!info) {
        queue.blocked = false
        return empty
      }
      if (!info.isFile() || !this.protector || info.size === 0 || info.size > maxBytes)
        throw new Error(readError)
      const blob = readFileSync(file)
      if (blob.length !== info.size) throw new Error(readError)
      const text = await this.protector.unprotect(blob)
      if (this.spaces.get(space) !== queue) return empty
      if (Buffer.byteLength(text) > maxBytes) throw new Error(readError)
      const data = JSON.parse(text)
      if (data?.version !== 1 || data.space !== space) throw new Error(readError)
      const result = snapshot(data.visits, data.days)
      queue.blocked = false
      // Remove expired rows from the protected file even if no new page is visited.
      if (result.visits.length !== data.visits.length) this.schedule(space, result.days, result.visits)
      return result
    } catch {
      if (this.spaces.get(space) !== queue) return empty
      queue.blocked = true
      throw new Error(readError)
    }
  }

  schedule(space: string, days: HistoryDays, visits: readonly Visit[]) {
    if (!regular(space)) return
    const queue = this.queue(space)
    clearTimeout(queue.timer)
    if (!enabled(days) || !this.protector || queue.blocked) return
    queue.timer = setTimeout(() => {
      void this.flush(space, days, visits)
    }, 650)
    queue.timer.unref()
  }

  async flush(space: string, days: HistoryDays, visits: readonly Visit[]): Promise<boolean> {
    if (!regular(space)) return false
    const queue = this.queue(space)
    clearTimeout(queue.timer)
    const protector = this.protector
    if (!enabled(days) || !protector || queue.blocked) return false
    let body: string
    try {
      body = JSON.stringify({ version: 1, space, ...snapshot(visits, days) })
      if (Buffer.byteLength(body) > maxBytes) throw new Error(writeError)
    } catch {
      this.report(writeError)
      return false
    }
    // Forgetting a Space detaches its entire queue, including pending OS operations.
    const current = () => this.spaces.get(space) === queue && !queue.blocked
    queue.writes = queue.writes
      .then(async () => {
        if (!current()) return false
        const blob = await protector.protect(body)
        if (!current()) return false
        if (!Buffer.isBuffer(blob) || !blob.length || blob.length > maxBytes) throw new Error(writeError)
        writeAtomic(join(this.dir, 'history-' + space + '.bin'), blob)
        return true
      })
      .catch(() => {
        if (current()) this.report(writeError)
        return false
      })
    return queue.writes
  }

  forget(space: string) {
    if (!regular(space)) return false
    return this.remove(space)
  }

  forgetAll() {
    return this.remove()
  }

  private remove(space?: string) {
    for (const [id, queue] of this.spaces) {
      if (space !== undefined && space !== id) continue
      clearTimeout(queue.timer)
      this.spaces.delete(id)
    }
    let ok = true
    try {
      for (const name of readdirSync(this.dir)) {
        const match = name.match(filePattern)
        if (!match || !regular(match[1]) || (space !== undefined && space !== match[1])) continue
        if (match[2] && !uuid.test(match[2])) continue
        // Include pending writeAtomic files left by an interrupted shutdown.
        try {
          unlinkSync(join(this.dir, name))
        } catch {
          ok = false
        }
      }
    } catch {
      ok = false
    }
    if (!ok) this.report('Could not remove saved history from disk.')
    return ok
  }
}
