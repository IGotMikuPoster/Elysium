import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { HistoryStore } from '../src/history-store.ts'
import { maxVisitCount, maxVisits } from '../src/history-model.ts'

const empty = { days: 0, visits: [] }
const visit = (changes = {}) => ({
  id: randomUUID(),
  title: 'Field guide',
  url: 'https://guide.test/sky?q=orion#map',
  time: Date.now(),
  count: 1,
  ...changes,
})

// Simulate the OS boundary with opaque, random tokens. Only this fixture can decode them.
function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const file = (space = 'personal') => join(dir, 'history-' + space + '.bin')
  const payloads = new Map()
  const protect = async (text) => {
    const key = randomUUID()
    payloads.set(key, text)
    return Buffer.from(key)
  }
  const unprotect = async (data) => {
    if (!payloads.has(data.toString())) throw new Error('Locked file at ' + dir)
    return payloads.get(data.toString())
  }
  const errors = []
  const open = (protector = { protect, unprotect }) =>
    new HistoryStore(dir, protector, (text) => errors.push(text))
  return { dir, file, protect, unprotect, errors, payloads, open, store: open() }
}

test('storage requires opt-in, an eligible Space and available account protection', async (t) => {
  const { dir, store, payloads, open } = profile(t)
  assert.deepEqual(await store.load('personal'), empty)
  assert.equal(await store.flush('personal', 0, [visit()]), false)
  assert.equal(await store.flush('personal', 8, [visit()]), false)
  assert.equal(await open(null).flush('personal', 30, [visit()]), false)
  for (const id of ['private', '', 'ab/c', '..', 'OTHER', 'a'.repeat(65)]) {
    store.schedule(id, 7, [visit()])
    assert.equal(await store.flush(id, 30, [visit()]), false)
    assert.deepEqual(await store.load(id), empty)
    assert.equal(store.forget(id), false)
  }
  assert.equal(payloads.size, 0)
  assert.deepEqual(readdirSync(dir), [])
})

test('protected files round trip by Space with exact fields, an empty opt-in and calendar expiry', async (t) => {
  const { dir, store, file, open, unprotect, protect } = profile(t)
  const row = visit({ count: 19 })
  const early = new Date(row.time)
  early.setDate(early.getDate() - 7)
  const expired = visit({ time: early.getTime() })
  assert.equal(await store.flush('personal', 7, [{ ...row, formValue: 'ignored' }, expired]), true)
  const data = readFileSync(file())
  assert.doesNotMatch(data.toString(), /guide|orion|personal|ignored/i)
  const body = { version: 1, space: 'personal', days: 7, visits: [row] }
  assert.deepEqual(JSON.parse(await unprotect(data)), body)
  assert.equal(await store.flush('study', 90, []), true)
  assert.deepEqual(readdirSync(dir).sort(), ['history-personal.bin', 'history-study.bin'])
  // A file that was within retention when saved may age out before the next start.
  writeFileSync(file(), await protect(JSON.stringify({ ...body, visits: [row, expired] })))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const next = open()
  assert.deepEqual(await next.load('personal'), { days: 7, visits: [row] })
  assert.deepEqual(await next.load('study'), { days: 90, visits: [] })
  t.mock.timers.tick(1000)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(JSON.parse(await unprotect(readFileSync(file()))), body)
  // An immediate change in retention has priority over the scheduled expiry write.
  writeFileSync(file(), await protect(JSON.stringify({ ...body, visits: [row, expired] })))
  const fresh = await next.load('personal')
  assert.equal(await next.flush('personal', 30, fresh.visits), true)
  t.mock.timers.tick(1000)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(JSON.parse(await unprotect(readFileSync(file()))), { ...body, days: 30 })
  assert.equal(next.forget('personal'), true)
  assert.deepEqual(await next.load('personal'), empty)
  assert.deepEqual(readdirSync(dir), ['history-study.bin'])
})

test('bad files pause writes until explicit removal without exposing paths or damaged data', async (t) => {
  const { store, protect, file, errors, open } = profile(t)
  const good = visit()
  const body = { version: 1, space: 'personal', days: 30, visits: [good] }
  const badRows = [
    null,
    { ...good, id: 'not-a-uuid' },
    { ...good, count: 0 },
    { ...good, count: maxVisitCount + 1 },
    { ...good, time: 0 },
    { ...good, time: 8.64e15 + 1 },
    { ...good, time: 12.5 },
    { ...good, url: 'file:///home' },
    { ...good, url: 'https://abc:def@guide.test/' },
    { ...good, title: ' ' },
    { ...good, title: 'x'.repeat(257) },
  ]
  const invalid = [
    { ...body, space: 'study' },
    { ...body, days: 0 },
    { ...body, days: '7' },
    { ...body, version: 2 },
    { ...body, visits: null },
    { ...body, visits: [good, good] },
    { ...body, visits: [good, visit({ time: good.time + 1 })] },
    { ...body, visits: Array(maxVisits + 1).fill(good) },
    ...badRows.map((row) => ({ ...body, visits: [row] })),
  ]
  for (const data of [
    Buffer.from('unreadable'),
    await protect('{"secret":"https://guide.test/"'),
    ...(await Promise.all(invalid.map((body) => protect(JSON.stringify(body))))),
  ]) {
    writeFileSync(file(), data)
    await assert.rejects(store.load('personal'), /^Error: Could not open saved history\.$/)
    assert.equal(await store.flush('personal', 7, [good]), false)
    assert.deepEqual(readFileSync(file()), data)
  }
  assert.equal(await store.flush('study', 7, [good]), true)
  assert.equal(store.forget('personal'), true)
  assert.equal(await store.flush('personal', 30, [good]), true)
  await assert.rejects(open(null).load('personal'), /Could not open saved history/)
  assert.deepEqual(errors, [])
})

test('oversized protected files are refused before unprotect and a failed save keeps the last good file', async (t) => {
  const { store, open, file, protect, errors } = profile(t)
  const oversized = 16 * 1024 * 1024 + 1
  writeFileSync(file(), 'bad')
  truncateSync(file(), oversized)
  const unprotect = t.mock.fn()
  await assert.rejects(open({ protect, unprotect }).load('personal'))
  assert.equal(unprotect.mock.callCount(), 0)
  store.forget('personal')
  assert.equal(await store.flush('personal', 30, [visit()]), true)
  const previous = readFileSync(file())
  const failing = open({
    protect: async () => {
      throw Error('guide.test in ' + file())
    },
  })
  assert.equal(await failing.flush('personal', 90, [visit()]), false)
  assert.equal(await open({ protect: async () => Buffer.alloc(oversized) }).flush('personal', 7, []), false)
  assert.equal(await store.flush('personal', 30, [visit({ count: -1 })]), false)
  assert.deepEqual(errors, Array(3).fill('Could not save browsing history.'))
  assert.deepEqual(readFileSync(file()), previous)
})

test('scheduled saves coalesce and an immediate flush cancels its Space timer', async (t) => {
  const { store, payloads } = profile(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const newest = visit()
  store.schedule('personal', 7, [visit()])
  store.schedule('personal', 7, [newest])
  store.schedule('work', 90, [visit()])
  assert.equal(await store.flush('work', 30, []), true)
  assert.equal(payloads.size, 1)
  t.mock.timers.tick(1000)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(payloads.size, 2)
  assert.deepEqual(await store.load('personal'), { days: 7, visits: [newest] })
  assert.deepEqual(await store.load('work'), { days: 30, visits: [] })
})

test('flush snapshots are stable, ordered per Space and independent across Spaces', async (t) => {
  const { open, unprotect, protect } = profile(t)
  const start = Promise.withResolvers()
  const release = Promise.withResolvers()
  const store = open({
    unprotect,
    protect: async (data) => {
      if (JSON.parse(data).days === 7) {
        start.resolve()
        await release.promise
      }
      return protect(data)
    },
  })
  const first = store.flush('personal', 7, [visit()])
  await start.promise
  const row = visit()
  const queued = [row]
  const second = store.flush('personal', 30, queued)
  queued.length = 0
  assert.equal(await store.flush('other', 90, []), true)
  release.resolve()
  assert.deepEqual(await Promise.all([first, second]), [true, true])
  assert.deepEqual(await store.load('personal'), { days: 30, visits: [row] })
})

test('forget invalidates queued, delayed and in-flight work before another opt-in', async (t) => {
  const { open, protect, unprotect, errors, dir } = profile(t)
  const start = Promise.withResolvers()
  const release = Promise.withResolvers()
  const store = open({
    unprotect,
    protect: async (data) => {
      if (JSON.parse(data).days === 7) {
        start.resolve()
        await release.promise
      }
      return protect(data)
    },
  })
  const old = store.flush('personal', 7, [visit()])
  await start.promise
  const queued = store.flush('personal', 30, [visit()])
  store.schedule('personal', 7, [visit()])
  assert.equal(store.forget('personal'), true)
  assert.equal(await store.flush('personal', 90, []), true)
  release.resolve()
  assert.deepEqual(await Promise.all([old, queued]), [false, false])
  assert.deepEqual(await store.load('personal'), { days: 90, visits: [] })
  const reader = open({ protect, unprotect: async (data) => unprotect(data) })
  const late = reader.load('personal')
  reader.forget('personal')
  assert.deepEqual(await late, empty)
  assert.deepEqual(readdirSync(dir), [])
  assert.deepEqual(errors, [])
})

test('forgetAll covers orphaned histories and pending saves while leaving unrelated files alone', async (t) => {
  const { dir, file, store, open, unprotect, protect } = profile(t)
  const other = ['preferences.json', 'history-notes.txt', 'history-bad.id.bin', 'history-personal.bin.backup']
  for (const name of other) writeFileSync(join(dir, name), 'unchanged')
  assert.equal(await store.flush('personal', 7, [visit()]), true)
  writeFileSync(file('removed-space'), 'orphan')
  writeFileSync(file() + '.' + randomUUID() + '.tmp', 'unfinished')
  const start = Promise.withResolvers()
  const release = Promise.withResolvers()
  const clearing = open({
    unprotect,
    protect: async (data) => {
      start.resolve()
      await release.promise
      return protect(data)
    },
  })
  const pending = clearing.flush('study', 30, [visit()])
  await start.promise
  clearing.schedule('personal', 7, [visit()])
  assert.equal(clearing.forgetAll(), true)
  release.resolve()
  assert.equal(await pending, false)
  assert.deepEqual(readdirSync(dir).sort(), other.sort())
})
