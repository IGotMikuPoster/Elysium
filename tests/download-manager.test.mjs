import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DownloadManager } from '../src/download-manager.ts'

// Keep Chromium's native states distinct from Elysium's display states.
class Transfer extends EventEmitter {
  state = 'progressing'
  paused = false
  resumable = false
  received = 0
  total = 100
  path = ''
  getURL = () => 'https://files.test/private-folder/info?ticket=sample-value#secret-section'
  getFilename = () => 'report.pdf'
  getSavePath = () => this.path
  getReceivedBytes = () => this.received
  getTotalBytes = () => this.total
  getCurrentBytesPerSecond = () => 17
  getState = () => this.state
  isPaused = () => this.paused
  canResume = () => this.resumable

  update(state = this.state) {
    this.state = state
    this.emit('updated', {}, state)
  }
  finish(state) {
    this.state = state
    this.emit('done', {}, state)
  }
  pause() {
    this.paused = true
    this.update()
  }
  resume() {
    this.paused = false
    this.update('progressing')
  }
  cancel() {
    this.finish('cancelled')
  }
}

function fixture(t) {
  let time = 1700000000000
  const changed = t.mock.fn()
  const message = t.mock.fn()
  const revealed = []
  const manager = new DownloadManager({
    now: () => time,
    changed,
    message,
    reveal: (file) => revealed.push(file),
  })
  t.after(() => manager.dispose())
  function start() {
    const item = new Transfer()
    manager.start(item)
    const id = manager.items[0].id
    return { item, id, row: () => manager.items.find((entry) => entry.id === id) }
  }
  return { manager, start, changed, message, revealed, tick: () => (time += 1000) }
}

test('download updates expose counts, final name and origin host without source or save paths', (t) => {
  const { manager, start, changed, tick } = fixture(t)
  const { item, row } = start()
  assert.equal(manager.activeCount, 1)
  assert.equal(row().host, 'files.test')
  assert.equal(row().file, 'report.pdf')
  assert.equal(row().state, 'progressing')
  const started = row().started
  const calls = changed.mock.callCount()
  tick()
  item.received = 25
  item.path = join(tmpdir(), 'sensitive-location', 'renamed.pdf')
  item.update()
  assert.ok(changed.mock.callCount() > calls)
  assert.equal(row().received, 25)
  assert.equal(row().total, 100)
  assert.equal(row().progress, 25)
  assert.ok(row().speed > 0)
  const sensitive = /private-folder|sample-value|secret-section|sensitive-location/
  assert.doesNotMatch(JSON.stringify(manager.items), sensitive)
  tick()
  item.received = 100
  item.finish('completed')
  assert.equal(manager.activeCount, 0)
  assert.equal(row().file, 'renamed.pdf')
  assert.equal(row().state, 'completed')
  assert.equal(row().progress, 100)
  assert.equal(row().received, 100)
  assert.equal(row().speed, 0)
  assert.ok(row().finished > started)
  assert.doesNotMatch(JSON.stringify(manager.items), sensitive)
})

test('unknown-length transfers show no invented percentage and strip directional controls', (t) => {
  const { manager } = fixture(t)
  const item = new Transfer()
  item.getFilename = () => 'notes\u202e.pdf'
  item.total = -1
  item.received = 64
  manager.start(item)
  assert.equal(manager.items[0].file, 'notes.pdf')
  assert.equal(manager.items[0].total, 0)
  assert.equal(manager.items[0].progress, 0)
  item.finish('completed')
  assert.equal(manager.items[0].progress, 100)
  assert.equal(manager.items[0].received, 64)
})

test('a busy list retains unfinished transfers and the latest 200 completions by finish order', (t) => {
  const { manager, start, tick } = fixture(t)
  const long = start()
  const first = start()
  first.item.finish('cancelled')
  for (let n = 0; n < 200; n++) {
    tick()
    start().item.finish('completed')
  }
  assert.equal(first.row(), undefined)
  assert.equal(manager.items.length, 201)
  assert.equal(manager.activeCount, 1)
  assert.equal(long.row().state, 'progressing')
  // The oldest transfer can be the newest completion.
  tick()
  long.item.finish('completed')
  assert.equal(manager.items.length, 200)
  assert.equal(manager.activeCount, 0)
  assert.equal(long.row()?.state, 'completed')
})

test('pause and resume batches respect native interruption eligibility and skip terminal items', async (t) => {
  const { manager, start } = fixture(t)
  const live = start()
  const offline = start()
  const retry = start()
  const stopped = start()
  stopped.item.finish('interrupted')
  offline.item.update('interrupted')
  retry.item.resumable = true
  retry.item.update('interrupted')
  assert.equal(manager.activeCount, 3)
  assert.equal(stopped.row().state, 'failed')
  assert.equal(offline.row().resumable, false)
  assert.equal(retry.row().resumable, true)
  await manager.action('pauseAll')
  assert.equal(live.row().state, 'paused')
  assert.equal(live.row().speed, 0)
  assert.equal(offline.row().state, 'interrupted')
  assert.equal(retry.row().state, 'interrupted')
  await manager.action('resume', offline.id)
  await manager.action('resumeAll')
  assert.equal(live.row().state, 'progressing')
  assert.equal(retry.row().state, 'progressing')
  assert.equal(offline.item.state, 'interrupted')
  assert.equal(stopped.item.state, 'interrupted')
  await manager.action('cancel', live.id)
  assert.equal(live.row().state, 'cancelled')
  await manager.action('remove', offline.id)
  await manager.action('clear')
  assert.equal(manager.activeCount, 2)
  assert.equal(manager.items.length, 2)
  assert.equal(offline.row().state, 'interrupted')
  assert.equal(retry.row().state, 'progressing')
})

test('show in folder only reveals tracked completed files and forgetting a record keeps the file', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-downloads-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const { manager, start, revealed, message } = fixture(t)
  const { item, id, row } = start()
  item.path = join(dir, 'report.pdf')
  writeFileSync(item.path, 'test')
  await manager.action('show', item.path)
  await manager.action('show', id)
  assert.deepEqual(revealed, [])
  item.finish('completed')
  await manager.action('show', id)
  assert.deepEqual(revealed, [item.path])
  unlinkSync(item.path)
  const before = message.mock.callCount()
  await manager.action('show', id)
  assert.equal(row().missing, true)
  assert.ok(message.mock.callCount() > before)
  assert.deepEqual(revealed, [item.path])

  const saved = start()
  saved.item.path = join(dir, 'saved.pdf')
  writeFileSync(saved.item.path, 'kept')
  saved.item.finish('completed')
  const pendingReveal = manager.action('show', saved.id)
  await manager.action('remove', saved.id)
  await pendingReveal
  assert.equal(saved.row(), undefined)
  await manager.action('show', saved.id)
  assert.equal(readFileSync(saved.item.path, 'utf8'), 'kept')
  assert.deepEqual(revealed, [item.path])
})

test('regular and Private controls stay separate, including late events after disposal', async (t) => {
  const regular = fixture(t)
  const temporary = fixture(t)
  const a = regular.start()
  const b = temporary.start()
  const c = temporary.start()
  await temporary.manager.action('cancel', a.id)
  await regular.manager.action('pause', b.id)
  assert.equal(a.item.state, 'progressing')
  assert.equal(b.item.paused, false)
  await temporary.manager.action('pause', b.id)
  c.item.update('interrupted')
  temporary.manager.dispose()
  assert.equal(b.item.state, 'cancelled')
  assert.equal(c.item.state, 'cancelled')
  assert.equal(b.item.listenerCount('updated'), 0)
  assert.equal(c.item.listenerCount('updated'), 0)
  assert.equal(temporary.manager.activeCount, 0)
  assert.deepEqual(temporary.manager.items, [])
  const calls = temporary.changed.mock.callCount()
  b.item.update()
  c.item.finish('interrupted')
  const late = new Transfer()
  temporary.manager.start(late)
  assert.equal(late.state, 'cancelled')
  assert.equal(temporary.changed.mock.callCount(), calls)
  assert.deepEqual(temporary.manager.items, [])
  assert.equal(regular.manager.activeCount, 1)
  assert.equal(a.row().state, 'progressing')
})
