import { randomUUID } from 'node:crypto'
import { saveSelection, sessionName } from './saved-model.ts'
import type { SavedStore } from './saved-store.ts'
import type { Tabs } from './tabs.ts'
import { spaceName, type Catalog } from './sessions.ts'
import { isTheme } from './theme-model.ts'
import { webURL, type SavedRequest, type SavedResult, type SavedSession, type SpaceMeta } from './shared.ts'

const expired = { error: 'Reopen Saved sessions in the original Space and try again.' }
const changed = { error: 'The selected tabs changed. Reopen Saved sessions to review them.' }

// Scope both the preview and the chosen live tabs to a single panel lifetime.
export class SavedLibrary {
  readonly id = randomUUID()
  readonly space: string
  private urls = new Map<number, string>()
  private preview?: SavedSession[]
  private busy = false

  private tabs: Tabs

  constructor(tabs: Tabs) {
    this.tabs = tabs
    this.space = tabs.space.id
    for (const p of tabs.pages) if (!p.home && !p.error && webURL(p.url)) this.urls.set(p.id, p.url)
  }

  private unchanged(entry: SavedSession) {
    return entry.pages.every(({ id, url }) => {
      const page = this.tabs.get(id)
      return this.urls.get(id) === url && page?.url === url && !page.home && !page.error
    })
  }

  async run(
    request: SavedRequest,
    store: SavedStore,
    valid: () => boolean,
    catalog: Catalog,
    saveCatalog: (next: Catalog) => boolean,
    close: (message: string) => void,
  ): Promise<SavedResult> {
    if (!request || !valid() || this.tabs.privateMode) return expired
    if (this.busy) return { error: 'Wait for the current operation to finish.' }
    this.busy = true
    const tabs = this.tabs
    try {
      let entry: SavedSession | undefined
      let message: string | undefined
      const existing = 'id' in request && this.preview?.find((item) => item.id === request.id)
      if (request.type !== 'list' && (!this.preview || ('id' in request && !existing))) return expired
      switch (request.type) {
        case 'list':
          break
        case 'clear':
          await store.clear(valid)
          message = 'Saved sessions cleared.'
          break
        case 'delete':
          if (!existing) return expired
          await store.remove(existing.id, valid)
          message = 'Session deleted.'
          break
        case 'save':
        case 'replace': {
          const name = request.type === 'save' ? sessionName(request.name) : existing && existing.name
          if (!name) return { error: 'Choose a session name of 1–60 characters.' }
          const copy = saveSelection(
            {
              space: tabs.space,
              pages: tabs.pages,
              tabGroups: tabs.tabGroups,
              active: tabs.active.id,
              split: tabs.split,
            },
            request.ids,
            name,
            request.type === 'replace' && existing ? existing.id : undefined,
          )
          if (!copy || !this.unchanged(copy)) return changed
          await store.put(copy, request.type === 'replace', () => valid() && this.unchanged(copy))
          entry = copy
          message = request.type === 'save' ? 'Session saved.' : 'Session replaced.'
          break
        }
        case 'rename': {
          if (!existing) return expired
          const name = sessionName(request.name)
          if (!name) return { error: 'Choose a session name of 1–60 characters.' }
          entry = { ...existing, name }
          await store.put(entry, true, valid)
          message = 'Session renamed.'
          break
        }
        case 'open': {
          if (!existing) return expired
          const page = existing.pages.find((p) => p.id === request.tab)
          if (!page) return changed
          tabs.add(page.url, true, undefined, page.pinned, page.muted)
          close('')
          return { opened: true }
        }
        case 'restore':
        case 'add': {
          if (!existing) return expired
          if (request.type === 'restore') {
            const name = spaceName(request.spaceName)
            if (!name) return { error: 'Choose a Space name of 1–32 characters.' }
            if (
              name.toLowerCase() === 'private' ||
              catalog.spaces.some((s) => s.name.toLowerCase() === name.toLowerCase())
            )
              return { error: 'That Space name is already in use.' }
            const { theme, icon } = existing.space
            const meta: SpaceMeta = {
              id: randomUUID(),
              name,
              icon,
              theme: isTheme(theme, catalog.customThemes) ? theme : 'Amethyst',
            }
            let failed = false
            const ok = tabs.reopenSession(existing, request.ids, () => {
              const spaces = [...catalog.spaces, meta]
              if (!saveCatalog({ ...catalog, spaces, current: meta.id })) {
                failed = true
                return
              }
              catalog.spaces = spaces
              catalog.current = meta.id
              return meta
            })
            if (failed) return { error: 'Could not save your new Space.' }
            if (!ok) return changed
            close('Session restored in ' + name + '.')
          } else {
            if (!tabs.reopenSession(existing, request.ids)) return changed
            const count = request.ids.length
            close(count + (count === 1 ? ' tab added.' : ' tabs added.'))
          }
          return { opened: true }
        }
        default:
          return expired
      }
      if (!valid()) return expired
      const result = await store.list()
      if (!valid()) return expired
      this.preview = result.sessions
      return { ...result, id: entry?.id, message }
    } catch (error) {
      if (!valid()) return expired
      return { error: error instanceof Error ? error.message : 'Could not update saved sessions.' }
    } finally {
      this.busy = false
    }
  }
}
