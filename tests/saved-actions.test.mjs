import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SavedLibrary } from '../src/saved-actions.ts'
import { saveSelection } from '../src/saved-model.ts'

function panel() {
  const space = { id: 'personal', name: 'Personal', theme: 'Forest', icon: 'Orbit' }
  const catalog = { spaces: [space], current: space.id, restore: false, customThemes: [] }
  const active = { id: 1, title: 'Notebook', url: 'https://notes.test/', muted: false, pinned: false }
  const session = saveSelection(
    { space, pages: [active], tabGroups: [], active: 1, split: null },
    [1],
    'First',
  )
  const index = { sessions: [session], unreadable: 0 }
  const store = { list: async () => index }
  const tabs = {
    space,
    pages: [active],
    active,
    tabGroups: [],
    split: null,
    get: (id) => tabs.pages.find((p) => p.id === id),
  }
  const library = new SavedLibrary(tabs)
  const messages = []
  const run = (request, save = () => true) =>
    library.run(
      request,
      store,
      () => !tabs.privateMode,
      catalog,
      save,
      (text) => messages.push(text),
    )
  return { session, store, tabs, catalog, run, messages, index }
}

test('a late read after switching to Private discloses no preview and rejects a competing write', async () => {
  const { run, store, tabs, index } = panel()
  const pending = Promise.withResolvers()
  store.list = () => pending.promise
  const reading = run({ type: 'list' })
  assert.match((await run({ type: 'clear' })).error, /Wait/)
  tabs.privateMode = true
  pending.resolve(index)
  const result = await reading
  assert.ok(result.error)
  assert.equal(result.sessions, undefined)
  assert.deepEqual(Object.keys(result), ['error'])
})

test('in-flight save becomes invalid if its source URL changes while Windows protects the copy', async () => {
  const { run, store, tabs } = panel()
  await run({ type: 'list' })
  const pending = Promise.withResolvers()
  let check
  store.put = async (entry, replace, valid) => {
    check = valid
    await pending.promise
    if (!valid()) throw new Error('Review changed tabs')
  }
  const result = run({ type: 'save', name: 'Study', ids: [1] })
  assert.equal(check(), true)
  tabs.active.url = 'https://notes.test/new'
  assert.equal(check(), false)
  pending.resolve()
  assert.equal((await result).error, 'Review changed tabs')
})

test('a failed Space write leaves the old catalog intact, retry restores with a fallback color', async () => {
  const { run, tabs, catalog, messages, session } = panel()
  session.space.theme = 'custom-' + randomUUID()
  const before = structuredClone(catalog)
  const request = { type: 'restore', id: session.id, spaceName: 'Research', ids: [1] }
  let restored
  tabs.reopenSession = (_session, _ids, create) => {
    restored = create()
    return !!restored
  }
  assert.ok((await run(request)).error)
  await run({ type: 'list' })
  assert.ok((await run(request, () => false)).error)
  assert.deepEqual(catalog, before)
  assert.equal(restored, undefined)
  assert.deepEqual(messages, [])
  let saved
  const result = await run(request, (value) => {
    saved = value
    return true
  })
  assert.equal(result.opened, true)
  assert.equal(restored.theme, 'Amethyst')
  assert.equal(restored.id, catalog.current)
  assert.equal(catalog.spaces.length, 2)
  assert.equal(catalog.restore, false)
  assert.deepEqual(saved, catalog)
  assert.equal(messages.length, 1)
})
