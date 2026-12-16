import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { SavedStore } from '../src/saved-store.ts'

const valid = () => true
const stale = () => false
const empty = { sessions: [], unreadable: 0 }
const session = (changes = {}) => ({
  id: randomUUID(),
  name: 'Lake trip',
  time: Date.now(),
  space: { id: 'personal', name: 'Personal', icon: 'Orbit', theme: 'Rose' },
  pages: [
    { id: 1, title: 'Hidden trail', url: 'https://guide.test/route?q=sky', pinned: false, muted: false },
  ],
  tabGroups: [],
  active: 1,
  split: null,
  ...changes,
})

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-saved-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  const folder = join(dir, 'saved-sessions')
  const file = (id) => join(folder, id + '.session')
  // Only this simulated account can turn the opaque on-disk tokens back into JSON.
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
  const open = (options = {}) => new SavedStore(dir, { protect, unprotect, ...options })
  return { dir, folder, file, protect, unprotect, open, store: open() }
}

test('ordered snapshots survive restart with only protected data and opaque filenames', async (t) => {
  const { dir, folder, file, unprotect, open, store } = profile(t)
  assert.deepEqual(await store.list(), empty)
  assert.deepEqual(readdirSync(dir), [])
  const older = session({ time: 1 })
  const newer = session({ name: 'Journal', time: 2 })
  const input = structuredClone(older)
  input.pages[0].extra = 'omit'
  const first = store.put(input, false, valid)
  input.pages[0].title = 'mutated'
  await Promise.all([first, store.put(newer, false, valid)])
  assert.deepEqual(readdirSync(folder).sort(), [older.id + '.session', newer.id + '.session'].sort())
  const bytes = readFileSync(file(older.id))
  assert.doesNotMatch(bytes.toString(), /Lake trip|Hidden trail|guide[.]test/)
  assert.deepEqual(JSON.parse(await unprotect(bytes)), { version: 1, session: older })
  const restarted = open()
  const result = await restarted.list()
  assert.deepEqual(result, { sessions: [newer, older], unreadable: 0 })
  result.sessions[0].pages.length = 0
  assert.deepEqual((await restarted.list()).sessions, [newer, older])
  const renamed = { ...newer, name: 'Travel notes' }
  await restarted.put(renamed, true, valid)
  await restarted.remove(older.id, valid)
  assert.deepEqual(await open().list(), { sessions: [renamed], unreadable: 0 })
  assert.deepEqual(readdirSync(folder), [newer.id + '.session'])
})

test('closing a panel releases its in-flight preview before the next panel reads it', async (t) => {
  const { store, open, unprotect } = profile(t)
  const copy = session()
  await store.put(copy, false, valid)
  let reads = 0
  const viewer = open({
    unprotect: async (bytes) => {
      reads++
      return unprotect(bytes)
    },
  })
  const first = viewer.list()
  viewer.dismiss()
  assert.deepEqual((await first).sessions, [copy])
  await viewer.flush()
  assert.deepEqual((await viewer.list()).sessions, [copy])
  assert.equal(reads, 2)
})

test('rejects duplicate names, invalid snapshots and unknown updates', async (t) => {
  const { store } = profile(t)
  const original = session()
  await assert.rejects(store.put(original, true, valid), /unavailable/)
  await store.put(original, false, valid)
  await assert.rejects(store.put(original, false, valid), /unavailable/)
  const other = session({ name: '  LAKE   trip  ' })
  await assert.rejects(store.put(other, false, valid), /already uses/)
  await store.put({ ...other, name: 'Work' }, false, valid)
  await assert.rejects(store.put(other, true, valid), /already uses/)
  await assert.rejects(store.put(session({ id: '../outside' }), false, valid), /Review/)
  await assert.rejects(
    store.put(session({ space: { ...original.space, id: 'private' } }), false, valid),
    /Review/,
  )
  await assert.rejects(store.remove('../outside', valid), /unavailable/)
  await assert.rejects(store.remove(original.id, stale), /original Space/)
  assert.equal((await store.list()).sessions.length, 2)
})

test('only explicit reset clears unreadable snapshots and interrupted writes', async (t) => {
  const { folder, file, protect, open, store } = profile(t)
  const readable = session()
  await store.put(readable, false, valid)
  const broken = session({ name: 'Damaged' })
  writeFileSync(file(broken.id), 'locked')
  writeFileSync(file(randomUUID()), await protect('{'))
  writeFileSync(file(randomUUID()), await protect(JSON.stringify({ version: 1, session: readable })))
  for (const [version, active] of [
    [2, 1],
    [1, 999],
  ]) {
    const bad = session({ active })
    writeFileSync(file(bad.id), await protect(JSON.stringify({ version, session: bad })))
  }
  writeFileSync(file(randomUUID()) + '.' + randomUUID() + '.tmp', 'partial')
  writeFileSync(file('unrelated'), 'keep')
  const unrelated = randomUUID() + '.session.notes.tmp'
  writeFileSync(join(folder, unrelated), 'keep')
  const directory = randomUUID() + '.session'
  mkdirSync(join(folder, directory))
  const restarted = open()
  const expected = { sessions: [readable], unreadable: 5 }
  assert.deepEqual(await restarted.list(), expected)
  await assert.rejects(restarted.remove(broken.id, valid), /unavailable/)
  await assert.rejects(restarted.put(broken, true, valid), /unavailable/)
  await assert.rejects(restarted.put(broken, false, valid), /Could not save/)
  assert.equal(readFileSync(file(broken.id), 'utf8'), 'locked')
  await assert.rejects(restarted.clear(stale), /original Space/)
  assert.deepEqual(await restarted.list(), expected)
  await restarted.clear(valid)
  assert.deepEqual(await open().list(), empty)
  assert.deepEqual(readdirSync(folder).sort(), [directory, 'unrelated.session', unrelated].sort())
})

test('failed account protection or disk access keeps old snapshots and hides error details', async (t) => {
  const { dir, file, store, open } = profile(t)
  const original = session()
  await store.put(original, false, valid)
  const before = readFileSync(file(original.id))
  for (const protect of [
    async () => {
      throw new Error('WIN32 failure at ' + dir)
    },
    async () => Buffer.alloc(0),
    async () => Buffer.alloc(8 * 1024 * 1024 + 1),
  ]) {
    const failed = open({ protect })
    await assert.rejects(failed.put({ ...original, name: 'New' }, true, valid), (error) => {
      assert.match(error.message, /^Could not (save|protect)/)
      assert.equal(error.stack, undefined)
      assert.ok(!error.message.includes(dir) && !error.message.includes('WIN32'))
      return true
    })
    assert.deepEqual(readFileSync(file(original.id)), before)
  }
  const blocked = profile(t)
  writeFileSync(blocked.folder, 'occupied')
  await assert.rejects(blocked.store.list(), { message: 'Could not open the saved sessions folder.' })
  await assert.rejects(blocked.store.put(original, false, valid), /Could not open/)
  assert.equal(readFileSync(blocked.folder, 'utf8'), 'occupied')
})

test('externally changed files cannot be overwritten or deleted using a stale library', async (t) => {
  const { file, store } = profile(t)
  const entry = session()
  await store.put(entry, false, valid)
  writeFileSync(file(entry.id), 'changed')
  await assert.rejects(store.put(entry, true, valid), /unavailable/)
  await assert.rejects(store.remove(entry.id, valid), /unavailable/)
  assert.equal(readFileSync(file(entry.id), 'utf8'), 'changed')
  assert.deepEqual(await store.list(), { sessions: [], unreadable: 1 })
})

test('flush waits for queued work and stale operations stop after asynchronous protection', async (t) => {
  const { open, protect } = profile(t)
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const store = open({
    async protect(text) {
      started.resolve()
      await release.promise
      return protect(text)
    },
  })
  let allowed = true
  const aborted = store.put(session(), false, () => allowed)
  const next = session()
  const succeeded = store.put(next, false, valid)
  let flushed = false
  const flush = store.flush().then(() => {
    flushed = true
  })
  await started.promise
  assert.equal(flushed, false)
  allowed = false
  release.resolve()
  await assert.rejects(aborted, /original Space/)
  await flush
  assert.deepEqual(await open().list(), { sessions: [next], unreadable: 0 })
  await succeeded
})

test('fifty files including unreadable snapshots fill the library but still allow updates', async (t) => {
  const { folder, file, store } = profile(t)
  mkdirSync(folder)
  for (let i = 0; i < 49; i++) writeFileSync(file(randomUUID()), 'locked')
  const last = session()
  await store.put(last, false, valid)
  const extra = session({ name: 'Extra' })
  await assert.rejects(store.put(extra, false, valid), /50/)
  await store.put({ ...last, name: 'Renamed' }, true, valid)
  await store.remove(last.id, valid)
  await store.put(extra, false, valid)
  assert.deepEqual(await store.list(), { sessions: [extra], unreadable: 49 })
})

test('loading bounds both individual and cumulative protected bytes before decoding', async (t) => {
  const { folder, file, open } = profile(t)
  mkdirSync(folder)
  const limit = 8 * 1024 * 1024
  for (let i = 0; i < 6; i++) {
    const path = file(randomUUID())
    writeFileSync(path, 'x')
    truncateSync(path, i === 0 ? limit + 1 : limit)
  }
  const sizes = []
  const store = open({
    async unprotect(data) {
      sizes.push(data.length)
      return '{}'
    },
  })
  assert.deepEqual(await store.list(), { sessions: [], unreadable: 6 })
  assert.deepEqual(sizes, [limit, limit, limit, limit])
})
