import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowsingHistory } from '../src/history.ts'

const space = 'personal'
const site = 'https://journal.test/'
const days = (days) => ({ type: 'setDays', days })
const remove = (...items) => ({ type: 'remove', ids: items.map((item) => item.id) })
const titles = (history, id = space) => history.snapshot(id).history.map((row) => row.title)

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 3, 12).getTime() })
  const dir = mkdtempSync(join(tmpdir(), 'elysium-journal-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const payloads = new Map()
  const protector = {
    async protect(text) {
      const key = String(payloads.size + 1)
      payloads.set(key, text)
      return Buffer.from(key)
    },
    async unprotect(bytes) {
      const text = payloads.get(bytes.toString())
      if (!text) throw Error('Unreadable')
      return text
    },
  }
  const open = () => new BrowsingHistory(dir, protector, () => {})
  const reopen = async () => {
    const next = open()
    await next.load([{ id: space }, { id: 'study' }, { id: 'private' }])
    return next
  }
  const delayNext = () => {
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const protect = protector.protect
    protector.protect = async (text) => {
      protector.protect = protect
      started.resolve()
      await release.promise
      return protect(text)
    }
    return { started: started.promise, finish: () => release.resolve() }
  }
  return { history: open(), dir, reopen, protector, delayNext }
}

test('saving needs per-Space consent, excludes Private and can be turned off', async (t) => {
  const { history, dir, reopen } = fixture(t)
  history.visit(space, site, 'Guide')
  history.visit('study', site, 'Study')
  history.visit('private', site, 'Private')
  assert.equal(history.snapshot(space).historyDays, 0)
  assert.deepEqual(titles(history, 'private'), [])
  assert.equal(history.snapshot('private').historyAvailable, false)
  assert.ok((await history.edit('private', days(7))).error)
  assert.ok((await history.edit(space, days(365))).error)
  assert.deepEqual(readdirSync(dir), [])
  await history.edit(space, days(30))
  await history.close()
  const next = await reopen()
  assert.equal(next.snapshot(space).historyDays, 30)
  assert.deepEqual(titles(next), ['Guide'])
  assert.deepEqual(titles(next, 'study'), [])
  await next.edit(space, days(0))
  assert.deepEqual(titles(next), [])
  next.visit(space, site, 'Session only')
  await next.close()
  assert.deepEqual(readdirSync(dir), [])
})

test('a failed protected save cannot enable retention or erase in-memory visits', async (t) => {
  const { history, protector, dir } = fixture(t)
  history.visit(space, site, 'Atlas')
  protector.protect = async () => {
    throw Error('Storage unavailable')
  }
  assert.ok((await history.edit(space, days(7))).error)
  assert.equal(history.snapshot(space).historyDays, 0)
  assert.deepEqual(titles(history), ['Atlas'])
  await history.close()
  assert.deepEqual(readdirSync(dir), [])
})

test('old page titles cannot overwrite a revisit, even within one millisecond', (t) => {
  const { history } = fixture(t)
  const first = history.visit(space, site, 'Old')
  const latest = history.visit(space, site, 'New')
  history.retitle(space, first, 'Stale title')
  assert.deepEqual(titles(history), ['New'])
  history.retitle(space, latest, 'Updated')
  history.retitle(space, latest, 'Final')
  assert.deepEqual(titles(history), ['Final'])
  assert.equal(history.snapshot(space).history[0].count, 2)
})

test('a new calendar day expires saved visits and undo, leaving session-only history alone', async (t) => {
  const { history, reopen } = fixture(t)
  history.visit('study', site, 'Session')
  history.visit(space, site, 'Last week')
  await history.edit(space, days(7))
  t.mock.timers.tick(6 * 86400000)
  history.refresh()
  assert.deepEqual(titles(history), ['Last week'])
  history.visit(space, site, 'Yesterday')
  const extra = history.visit(space, site + 'extra', 'Removed')
  await history.edit(space, remove(extra))
  assert.equal(history.snapshot(space).historyUndo, true)
  t.mock.timers.tick(86400000)
  assert.equal(history.refresh(), true)
  assert.equal(history.refresh(), false)
  assert.equal(history.snapshot(space).historyUndo, false)
  assert.deepEqual(titles(history), ['Yesterday'])
  assert.deepEqual(titles(history, 'study'), ['Session'])
  await history.close()
  assert.deepEqual(titles(await reopen()), ['Yesterday'])
})

test('a change that crosses midnight uses the retention cutoff when protection finishes', async (t) => {
  const { history, delayNext } = fixture(t)
  history.visit(space, site, 'January 3')
  t.mock.timers.setTime(new Date(2026, 0, 9, 23, 59, 59).getTime())
  history.refresh()
  const gate = delayNext()
  const saving = history.edit(space, days(7))
  await gate.started
  t.mock.timers.tick(1000)
  history.refresh()
  gate.finish()
  await saving
  assert.equal(history.snapshot(space).historyDays, 7)
  assert.deepEqual(titles(history), [])
  await history.close()
})

test('remove and undo update the saved list, while clear keeps retention enabled', async (t) => {
  const { history, reopen } = fixture(t)
  const first = history.visit(space, site, 'Guide')
  t.mock.timers.tick(10)
  const second = history.visit(space, site + 'notes', 'Notes')
  await history.edit(space, days(7))
  await history.edit(space, remove(first))
  assert.deepEqual(titles(await reopen()), ['Notes'])
  await history.edit(space, { type: 'undo' })
  assert.deepEqual(titles(await reopen()), ['Notes', 'Guide'])
  await history.edit(space, remove(first, second))
  history.dismiss()
  assert.ok((await history.edit(space, { type: 'undo' })).error)
  history.visit(space, site, 'New')
  await history.edit(space, { type: 'clear' })
  const saved = await reopen()
  assert.deepEqual(titles(saved), [])
  assert.equal(saved.snapshot(space).historyDays, 7)
  assert.equal(history.snapshot(space).historyUndo, false)
})

test('undo restores the order of tied timestamps and keeps concurrent title updates', async (t) => {
  const { history, delayNext, reopen } = fixture(t)
  const earlier = history.visit(space, site, 'Earlier')
  const latest = history.visit(space, site + 'latest', 'Latest')
  await history.edit(space, days(7))
  const gate = delayNext()
  const removing = history.edit(space, remove(latest))
  await gate.started
  assert.ok((await history.edit(space, { type: 'undo' })).error)
  history.retitle(space, earlier, 'Revised')
  gate.finish()
  await removing
  await history.edit(space, { type: 'undo' })
  assert.deepEqual(titles(await reopen()), ['Latest', 'Revised'])
})

test('an unreadable file survives visits and quitting until explicit discard', async (t) => {
  const { dir, reopen } = fixture(t)
  const file = join(dir, 'history-personal.bin')
  writeFileSync(file, 'broken')
  const history = await reopen()
  assert.equal(history.snapshot(space).historyPaused, true)
  assert.equal(history.snapshot(space).historyAvailable, false)
  history.visit(space, site, 'Session')
  assert.ok((await history.edit(space, days(7))).error)
  await history.close()
  assert.equal(readFileSync(file, 'utf8'), 'broken')
  const next = await reopen()
  next.visit(space, site, 'Current')
  await next.edit(space, { type: 'discard' })
  assert.equal(next.snapshot(space).historyPaused, false)
  assert.deepEqual(readdirSync(dir), [])
  assert.deepEqual(titles(next), ['Current'])
  await next.edit(space, days(7))
  assert.deepEqual(titles(await reopen()), ['Current'])
})

test('shutdown waits for opt-in and flushes visits that arrived during protection', async (t) => {
  const { history, reopen, delayNext } = fixture(t)
  history.visit(space, site, 'Earlier')
  const gate = delayNext()
  const pending = history.edit(space, days(90))
  await gate.started
  assert.equal(history.snapshot(space).historyDays, 0)
  assert.ok((await history.edit(space, days(7))).error)
  const later = history.visit(space, site + 'live', 'Loading')
  history.retitle(space, later, 'Later')
  const closing = history.close()
  history.visit(space, site + 'closed', 'Too late')
  gate.finish()
  await Promise.all([pending, closing])
  const next = await reopen()
  assert.equal(next.snapshot(space).historyDays, 90)
  assert.deepEqual(titles(next), ['Later', 'Earlier'])
})

test('dropping a Space and clearing all histories invalidate pending saves', async (t) => {
  const { history, dir, delayNext } = fixture(t)
  history.visit(space, site, 'Personal')
  await history.edit(space, days(7))
  const dropping = delayNext()
  const first = history.edit('study', days(30))
  await dropping.started
  assert.equal(history.drop('study'), true)
  dropping.finish()
  await first
  assert.deepEqual(readdirSync(dir), ['history-personal.bin'])
  const clearing = delayNext()
  const second = history.edit(space, days(90))
  await clearing.started
  assert.equal(history.clearAll(), true)
  clearing.finish()
  await second
  await history.close()
  assert.deepEqual(readdirSync(dir), [])
  assert.equal(history.snapshot(space).historyDays, 0)
})
