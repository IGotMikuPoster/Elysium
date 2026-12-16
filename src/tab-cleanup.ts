import { randomUUID } from 'node:crypto'
import {
  cleanupRows,
  validCleanupRequest,
  type CleanupMode,
  type CleanupRequest,
  type CleanupResult,
  type CleanupState,
} from './cleanup-model.ts'
import type { Tabs } from './tabs.ts'

export type CleanupIntent = { anchor: number; mode: CleanupMode }
type Selection = Extract<CleanupRequest, { type: 'review' }>
type Plan = { token: string; request: Selection; addresses: Map<number, string>; order: string }
const changed = { error: 'The tabs changed. Review your selection again.' }
const tabCount = (count: number) => count + (count === 1 ? ' tab' : ' tabs')

// A confirmation can only apply to the exact selection the main process
// reviewed, within a single panel and Space. Closing the panel revokes it.
export class TabCleanup {
  readonly id = randomUUID()
  private tabs: Tabs
  private space: string
  private source: number
  private intent: CleanupIntent
  private plan?: Plan
  private busy = false

  constructor(tabs: Tabs, intent?: CleanupIntent) {
    this.tabs = tabs
    this.space = tabs.space.id
    this.source = tabs.active.id
    this.intent = intent ?? { anchor: this.source, mode: 'duplicates' }
  }
  valid() {
    return (
      this.tabs.space.id === this.space &&
      this.tabs.active.id === this.source &&
      !!this.tabs.get(this.intent.anchor)
    )
  }
  get snapshot(): CleanupState {
    return { ...this.intent, id: this.id, undo: this.tabs.cleanupCount, busy: this.busy }
  }
  private order() {
    return JSON.stringify(this.tabs.pages.map((page) => [page.id, page.group, page.pinned]))
  }
  private eligible(request: Selection) {
    const rows = cleanupRows(this.tabs.cleanupInput(), request.mode, this.intent.anchor, request.minutes)
    const allowed = new Map(rows.filter((r) => r.selectable).map((row) => [row.tab.id, row]))
    const matches = new Map<number, string>()
    for (const { id, revision } of request.targets) {
      const row = allowed.get(id)
      if (row && row.revision === revision) matches.set(id, row.tab.url)
    }
    return matches
  }
  private review(request: Selection): CleanupResult {
    const addresses = this.eligible(request)
    if (addresses.size !== request.targets.length) return changed
    const token = randomUUID()
    this.plan = { token, request, addresses, order: this.order() }
    return { token, count: addresses.size }
  }
  async run(request: unknown, current: () => boolean, refresh: () => void): Promise<CleanupResult> {
    if (!current() || !this.valid()) return changed
    if (this.busy) return { error: 'Wait for the current cleanup to finish.' }
    const plan = this.plan
    this.plan = undefined
    if (!validCleanupRequest(request)) return { error: 'Choose a valid set of tabs.' }
    if (request.type === 'review') return this.review(request)
    if (request.type === 'undo') {
      const count = this.tabs.undoCleanup()
      return count
        ? { count, message: 'Restored ' + tabCount(count) + '. They will load when you select them.' }
        : { error: 'There is no cleanup to undo in this Space.' }
    }
    if (!plan || plan.token !== request.token || plan.order !== this.order()) return changed
    const checked = this.eligible(plan.request)
    if ([...plan.addresses].some(([id, url]) => checked.get(id) !== url)) return changed

    this.busy = true
    refresh()
    try {
      const targets = new Map(plan.request.targets.map((t) => [t.id, t.revision]))
      const live = () => current() && this.valid()
      const released = await this.tabs.releaseForCleanup(targets, live)
      if (!live() || plan.order !== this.order()) return changed
      // Check duplicate keepers, tab positions, revisions and protections
      // again after asynchronous beforeunload handlers have had their turn.
      const eligible = this.eligible(plan.request)
      const ids = new Set([...released].filter((id) => eligible.get(id) === plan.addresses.get(id)))
      const count = this.tabs.archiveCleanup(ids)
      if (!count) return { error: 'No tabs closed. They changed, became busy or asked to stay open.' }
      const skipped = targets.size - count
      return {
        count,
        message: 'Closed ' + tabCount(count) + '.' + (skipped ? ' Kept ' + tabCount(skipped) + ' open.' : ''),
      }
    } finally {
      this.busy = false
      if (current()) refresh()
    }
  }
}
