import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { PageRecovery } from '../src/page-recovery.ts'

const url = 'https://local.test/read?edition=2#notes'
function failure(id = 1) {
  const wc = {
    loaded: false,
    loading: false,
    closed: false,
    isDestroyed: () => wc.closed,
    isLoadingMainFrame: () => wc.loading,
    navigationHistory: { canGoBack: () => wc.loaded },
  }
  return { id, url, home: false, failure: 'attempt-' + id, error: 'ERR_TIMED_OUT', view: { webContents: wc } }
}
const book = { url, id: 'private-id', title: 'Saved text', time: 123456, progress: 0.2, highlightCount: 5 }

test('recovery offers only the exact saved title and date and keeps its book ID in the main process', async () => {
  const checks = []
  let changes = 0
  const recovery = new PageRecovery(
    {
      find: async (address) => {
        checks.push(address)
        return book
      },
    },
    () => changes++,
  )
  const page = failure()
  const mismatch = { ...failure(2), url: url + '2' }
  recovery.sync([page, mismatch], false)
  const { id } = recovery.snapshot(page)
  recovery.sync([page, mismatch], false)
  assert.equal(recovery.resolve(page, id, 'offline'), undefined)
  await flush()
  assert.equal(changes, 1)
  assert.deepEqual(checks, [url, mismatch.url])
  assert.deepEqual(recovery.snapshot(page), {
    id,
    back: false,
    saved: { title: book.title, time: book.time },
  })
  assert.deepEqual(recovery.resolve(page, id, 'offline'), {
    action: 'offline',
    copy: { id, book: book.id, failure: page.failure, url },
  })
  assert.equal(recovery.snapshot(mismatch).saved, undefined)
  assert.equal(recovery.resolve(mismatch, id, 'retry'), undefined)
  assert.equal(recovery.resolve(page, id, 'override'), undefined)
})

test('replaced failures, hidden pages and a new view at the same address invalidate late results', async () => {
  const reads = []
  let changed = 0
  const recovery = new PageRecovery(
    { find: () => new Promise((resolve) => reads.push(resolve)) },
    () => changed++,
  )
  const page = failure()
  recovery.sync([page], false)
  const first = recovery.snapshot(page)
  page.failure = 'new failure'
  assert.equal(recovery.resolve(page, first.id, 'edit'), undefined)
  recovery.sync([page], false)
  const second = recovery.snapshot(page)
  assert.notEqual(first.id, second.id)
  recovery.sync([], false)
  recovery.sync([page], false)
  const third = recovery.snapshot(page)
  assert.notEqual(second.id, third.id)
  reads[0](book)
  reads[1](book)
  await flush()
  assert.equal(changed, 0)
  assert.equal(recovery.snapshot(page).saved, undefined)
  page.error = undefined
  reads[2](book)
  await flush()
  assert.equal(changed, 0)
  assert.equal(recovery.snapshot(page), undefined)
})

test('Private skips the regular index and cannot inherit an unfinished lookup', async () => {
  let done
  let reads = 0,
    changed = 0
  const recovery = new PageRecovery(
    {
      find: () =>
        new Promise((resolve) => {
          done = resolve
          reads++
        }),
    },
    () => changed++,
  )
  const page = failure()
  recovery.sync([page], false)
  const before = recovery.snapshot(page)
  recovery.sync([page], true)
  done(book)
  await flush()
  assert.equal(reads, 1)
  assert.equal(changed, 0)
  const current = recovery.snapshot(page)
  assert.notEqual(current.id, before.id)
  assert.equal(current.saved, undefined)
  assert.equal(recovery.resolve(page, current.id, 'offline'), undefined)
  assert.equal(recovery.resolve(page, before.id, 'retry'), undefined)
  assert.deepEqual(recovery.resolve(page, current.id, 'retry'), { action: 'retry' })
})

test('back follows live history, while retry and stop are specific to one navigation phase', () => {
  const recovery = new PageRecovery(null, () => assert.fail())
  const page = failure()
  const wc = page.view.webContents
  recovery.sync([page], false)
  const { id } = recovery.snapshot(page)
  assert.equal(recovery.resolve(page, id, 'back'), undefined)
  wc.loaded = true
  assert.deepEqual(recovery.resolve(page, id, 'back'), { action: 'back' })
  assert.deepEqual(recovery.resolve(page, id, 'edit'), { action: 'edit' })
  assert.equal(recovery.resolve(page, id, 'stop'), undefined)
  wc.loading = true
  assert.equal(recovery.resolve(page, id, 'retry'), undefined)
  recovery.sync([page], false)
  const busy = recovery.snapshot(page)
  assert.notEqual(busy.id, id)
  assert.deepEqual(recovery.resolve(page, busy.id, 'stop'), { action: 'stop' })
  assert.equal(recovery.resolve(page, busy.id, 'edit'), undefined)
  wc.loading = false
  recovery.sync([page], false)
  assert.equal(recovery.resolve(page, busy.id, 'stop'), undefined)
  assert.equal(recovery.resolve(page, id, 'retry'), undefined)
  wc.closed = true
  assert.equal(recovery.snapshot(page).back, false)
})

test('unavailable storage leaves retry usable and local or hidden pages do not begin a lookup', async () => {
  let attempts = 0
  const recovery = new PageRecovery(
    {
      find: async () => {
        attempts++
        throw new Error('test')
      },
    },
    () => assert.fail(),
  )
  const page = failure()
  recovery.sync(
    [
      { ...failure(2), home: true },
      { ...failure(3), url: 'file:///example' },
      { ...failure(4), error: undefined },
      page,
    ],
    false,
  )
  await flush()
  assert.equal(attempts, 1)
  const { id, saved } = recovery.snapshot(page)
  assert.equal(saved, undefined)
  assert.deepEqual(recovery.resolve(page, id, 'retry'), { action: 'retry' })
  page.home = true
  assert.equal(recovery.resolve(page, id, 'edit'), undefined)
})
