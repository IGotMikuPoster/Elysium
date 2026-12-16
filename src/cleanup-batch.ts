import type { Page, SpaceState } from './tabs.ts'
import type { TabGroup } from './shared.ts'
import { tidyGroups } from './tab-groups.ts'

// Keep only the parked pages, plus enough structural data to put them back.
// Live survivor objects and their current navigation state stay in the Space.
export type CleanupUndo = {
  removed: Page[]
  order: number[]
  parents: Map<number, number>
  groups: TabGroup[]
  closed: SpaceState['closed']
}

export function forgetLayout(space: SpaceState) {
  space.groupUndo = undefined
  space.cleanupUndo = undefined
}

export function archiveCleanup(
  space: SpaceState,
  ids: Set<number>,
  record: (page: Page) => SpaceState['closed'][number],
) {
  const removed = space.pages.filter((page) => ids.has(page.id))
  if (
    !removed.length ||
    removed.length !== ids.size ||
    removed.some(
      (page) =>
        page.view || page.home || page.pinned || page === space.active || space.split?.ids.includes(page.id),
    )
  )
    return 0
  const survivors = space.pages.filter((page) => !ids.has(page.id))
  const previous = space.closed
  const recent = removed.slice(-20).reverse().map(record)
  const parents = new Map<number, number>()
  const byID = new Map(removed.map((page) => [page.id, page]))
  for (const page of survivors) {
    if (!page.parent || !ids.has(page.parent)) continue
    parents.set(page.id, page.parent)
    // A linked tab and its parent can be in the same batch.
    let parent: number | undefined = page.parent
    for (let depth = 0; parent && byID.has(parent); depth++) {
      parent = depth < removed.length ? byID.get(parent)?.parent : undefined
    }
    page.parent = parent
  }
  space.cleanupUndo = {
    removed,
    order: space.pages.map((p) => p.id),
    parents,
    groups: space.tabGroups.slice(),
    closed: previous,
  }
  space.groupUndo = undefined
  space.closed = [...recent, ...previous].slice(0, 20)
  space.pages = survivors
  tidyGroups(space.pages, space.tabGroups)
  return removed.length
}

export function restoreCleanup(space: SpaceState) {
  const before = space.cleanupUndo
  if (!before) return 0
  space.cleanupUndo = undefined
  if (space.pages.length + before.removed.length !== before.order.length) return 0
  const byID = new Map([...space.pages, ...before.removed].map((p) => [p.id, p]))
  if (byID.size !== before.order.length || before.order.some((id) => !byID.has(id))) return 0
  space.pages = before.order.map((id) => byID.get(id)!)
  for (const [id, parent] of before.parents) byID.get(id)!.parent = parent
  space.tabGroups = before.groups
  space.closed = before.closed
  return before.removed.length
}
