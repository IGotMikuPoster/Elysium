import { randomUUID } from 'node:crypto'
import type { Tabs } from './tabs.ts'
import { branchHistory, readTrail, validTrailRequest, type TrailDirection } from './trail-model.ts'

// A row refers to one slot of one tab's native navigation stack. A URL alone
// cannot tell two visits to the same page apart.
export function createTrail(tabs: Tabs, direction: TrailDirection) {
  const source = tabs.active
  const space = tabs.space.id
  const revision = tabs.pageRevision(source)
  const contents = tabs.contents
  const url = source.url
  const error = source.error
  const history = contents && !contents.isDestroyed() ? contents.navigationHistory : undefined
  const snapshot = readTrail(history, randomUUID(), source.home, direction)

  function valid() {
    return (
      tabs.active === source &&
      tabs.space.id === space &&
      tabs.pageRevision(source) === revision &&
      tabs.contents === contents &&
      !contents?.isDestroyed() &&
      source.home === snapshot.home &&
      source.url === url &&
      source.error === error
    )
  }
  function choose(request: unknown, dismiss: () => void): { error?: string } {
    if (!history || !valid() || !validTrailRequest(snapshot, request))
      return { error: 'Choose a page from this tab’s current history.' }
    const { index, target } = request
    const saved = snapshot.entries.find((item) => item.index === index)!
    try {
      if (
        history.length() !== snapshot.total ||
        history.getActiveIndex() !== snapshot.current ||
        history.getEntryAtIndex(index)?.url !== saved.url
      )
        return { error: 'This tab changed. Reopen Tab history.' }
    } catch {
      return { error: 'That page is no longer available in this tab.' }
    }
    if (target === 'current') {
      dismiss()
      tabs.goToEntry(index)
      return {}
    }
    const copy = branchHistory(snapshot, index)
    if (!copy) return { error: 'This page could not be opened in a new tab.' }
    dismiss()
    const page = tabs.add(copy, target === 'new', source.id, false, source.muted)
    if (target === 'split') tabs.pair(page.id)
    else if (target === 'background') tabs.focus()
    return {}
  }
  return { snapshot, valid, choose }
}
