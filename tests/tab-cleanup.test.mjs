import assert from 'node:assert/strict'
import test from 'node:test'
import { TabCleanup } from '../src/tab-cleanup.ts'

// Keep the release step under test control so tabs can change between
// confirmation and Chromium's answer to the beforeunload request.
function panel() {
  const pages = [1, 2, 3, 4].map((id) => ({
    id,
    pinned: false,
    parked: false,
    url: id === 1 ? 'https://first.test/' : 'https://shared.test/',
  }))
  const memory = pages.map(({ id }) => ({
    id,
    revision: 1,
    keepAwake: false,
    idleMinutes: id,
    status: id === 1 ? 'current' : 'ready',
  }))
  const archived = []
  const pending = Promise.withResolvers()
  let open = true
  const tabs = {
    space: { id: 'personal' },
    pages,
    active: pages[0],
    cleanupCount: 0,
    get: (id) => pages.find((tab) => tab.id === id),
    cleanupInput: () => ({ tabs: pages, active: tabs.active.id, memory, tabGroups: [], split: null }),
    releaseForCleanup: () => pending.promise,
    archiveCleanup: (ids) => {
      archived.push(...ids)
      return ids.size
    },
  }
  const view = new TabCleanup(tabs)
  const run = (request) =>
    view.run(
      request,
      () => open,
      () => {},
    )
  const review = () =>
    run({
      type: 'review',
      mode: 'duplicates',
      minutes: 30,
      targets: [3, 4].map((id) => ({ id, revision: 1 })),
    })
  const close = (token) => run({ type: 'close', token })
  const finish = (...ids) => pending.resolve(new Set(ids))
  return {
    tabs,
    view,
    review,
    close,
    finish,
    archived,
    memory,
    dismiss: () => {
      open = false
    },
  }
}

test('a replaced review or a second confirmation cannot close another batch', async () => {
  const { review, close, view, finish, archived } = panel()
  const first = await review()
  const second = await review()
  assert.notEqual(first.token, second.token)
  assert.ok((await close(first.token)).error)
  assert.equal(view.snapshot.busy, false)
  const { token } = await review()
  const closing = close(token)
  assert.equal(view.snapshot.busy, true)
  assert.ok((await close(token)).error)
  assert.ok((await review()).error)
  finish(4)
  assert.equal((await closing).count, 1)
  assert.deepEqual(archived, [4])
  assert.equal(view.snapshot.busy, false)
  assert.ok((await close(token)).error)
})

test('leaving the panel or changing the tab layout during release aborts removal', async () => {
  for (const change of [
    (p) => p.dismiss(),
    (p) => {
      p.tabs.space.id = 'private'
    },
    (p) => {
      p.tabs.active = p.tabs.pages[1]
    },
    (p) => p.tabs.pages.reverse(),
    (p) => {
      p.tabs.pages[1].group = 'new-group'
    },
    (p) => {
      p.tabs.pages[2].pinned = true
    },
  ]) {
    const p = panel()
    const { token } = await p.review()
    const closing = p.close(token)
    change(p)
    p.finish(3, 4)
    assert.ok((await closing).error)
    assert.deepEqual(p.archived, [])
    assert.equal(p.view.snapshot.busy, false)
  }
})

test('a keeper navigating away during release leaves another copy in the strip', async () => {
  const p = panel()
  const { token } = await p.review()
  const closing = p.close(token)
  p.tabs.pages[1].url = 'https://another.test/'
  p.finish(3, 4)
  assert.equal((await closing).count, 1)
  assert.deepEqual(p.archived, [4])
})

test('late changes to an individual target keep that tab in the strip', async () => {
  for (const change of [
    (p) => {
      p.memory[2].revision++
    },
    (p) => {
      p.memory[2].status = 'download'
    },
    (p) => {
      p.tabs.pages[2].url += '?another'
    },
    (p) => {
      p.tabs.pages[2].siteAwake = true
    },
  ]) {
    const p = panel()
    const { token } = await p.review()
    const closing = p.close(token)
    change(p)
    p.finish(3, 4)
    assert.equal((await closing).count, 1)
    assert.deepEqual(p.archived, [4])
  }
})
