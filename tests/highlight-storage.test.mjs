import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { articleFrom } from '../src/reading.ts'
import { highlightPageSize } from '../src/shared.ts'
import { Shelf } from '../src/shelf.ts'

const active = () => true
const story = (name = 'meadow') =>
  articleFrom({
    title: 'Field guide to ' + name,
    author: 'A. Walker',
    url: 'https://' + name + '.test/trail',
    blocks: Array.from({ length: highlightPageSize + 3 }, (_, i) => ({
      kind: 'paragraph',
      parts: [
        { text: 'Cliff ' },
        { text: 'trail', style: 'bold' },
        { text: ' stop ' + i + ' overlooks the valley.' },
      ],
    })),
  })
const add = (block = 0, note = 'Pack a compass', color = 'Mint') => ({
  type: 'add',
  draft: { startBlock: block, startOffset: 0, endBlock: block, endOffset: 11, note, color },
})
const search = (query = '', color, offset = 0) => ({ type: 'highlights', query, color, offset })

// The fake account protector keeps plaintext in memory. Temporary files contain
// only opaque handles, so tests can also check for unintended plaintext writes.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-notes-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const folder = join(dir, 'reading')
  const entries = new Map()
  const protector = {
    protect: t.mock.fn(async (text) => {
      const key = randomUUID()
      entries.set(key, text)
      return Buffer.from(key)
    }),
    unprotect: t.mock.fn(async (bytes) => {
      const text = entries.get(bytes.toString())
      if (!text) throw new Error('Unreadable file')
      return text
    }),
  }
  const reload = () => new Shelf(dir, protector, assert.fail)
  const path = (id) => join(folder, id + '.article')
  const bytes = (id) => readFileSync(path(id))
  const record = (id) => JSON.parse(entries.get(bytes(id).toString()))
  const put = async (id, record) => writeFileSync(path(id), await protector.protect(JSON.stringify(record)))
  return { folder, shelf: reload(), reload, protector, bytes, record, put }
}

// Pause one read or write at the same await boundary as the real protector.
function pause(protector, method) {
  const reached = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const original = protector[method]
  protector[method] = async (input) => {
    protector[method] = original
    reached.resolve()
    await resume.promise
    return original(input)
  }
  return { started: reached.promise, resume: resume.resolve }
}

test('the first highlight commits article and note together in one protected record', async (t) => {
  const { shelf, reload, folder, bytes, record, protector } = fixture(t)
  const article = story()
  const gate = pause(protector, 'protect')
  const pending = shelf.annotate(article, undefined, 0.42, add(), active)
  await gate.started
  assert.deepEqual(readdirSync(folder), [])
  gate.resume()
  const { book, selected, highlights } = await pending
  assert.equal(protector.protect.mock.callCount(), 1)
  assert.deepEqual(readdirSync(folder), [book.id + '.article'])
  assert.deepEqual(highlights, [{ ...add().draft, id: selected }])
  assert.deepEqual(record(book.id), { version: 2, article, progress: 0.42, time: book.time, highlights })
  for (const field of [article.title, article.url, highlights[0].note, selected])
    assert.equal(bytes(book.id).includes(field), false)
  assert.equal(book.highlightCount, 1)
  const reopened = reload()
  assert.deepEqual(await reopened.open(book.id), { article, book, highlights })
  assert.deepEqual(await reopened.list(), { list: [book], unreadable: 0 })
  assert.ok((await shelf.annotate(article, undefined, 0, add(1), active)).error)
  assert.equal(protector.protect.mock.callCount(), 1)
})

test('an expired reader cannot save an article or change an existing copy after protection starts', async (t) => {
  const { shelf, reload, protector, folder, bytes } = fixture(t)
  const article = story()
  for (const progress of [NaN, Infinity, -0.1, 1.1])
    assert.ok((await shelf.annotate(article, undefined, progress, add(), active)).error)
  assert.ok((await shelf.annotate(article, undefined, 0, add(), () => false)).error)
  assert.equal(protector.protect.mock.callCount(), 0)
  async function cancelled(id) {
    let current = true
    const gate = pause(protector, 'protect')
    const saving = shelf.annotate(article, id, 0.1, add(1), () => current)
    await gate.started
    current = false
    gate.resume()
    assert.ok((await saving).error)
  }
  await cancelled()
  assert.deepEqual(readdirSync(folder), [])
  assert.equal(await shelf.find(article.url), undefined)
  const { book, highlights } = await shelf.annotate(article, undefined, 0.3, add(), active)
  const before = bytes(book.id)
  await cancelled(book.id)
  assert.deepEqual(bytes(book.id), before)
  assert.deepEqual(await reload().open(book.id), { article, book, highlights })
})

test('a legacy article gains and loses highlights without changing its identity, date or reading position', async (t) => {
  const { shelf, record, put, reload } = fixture(t)
  await shelf.list()
  const id = randomUUID()
  const article = story()
  const legacy = { version: 1, time: 12345, progress: 0.6, article }
  await put(id, legacy)
  const current = reload()
  const original = await current.open(id)
  const first = await current.annotate(article, id, 0, add(), active)
  assert.equal(record(id).version, 2)
  assert.deepEqual(first.book, { ...original.book, highlightCount: 1 })
  const edited = await current.annotate(
    article,
    id,
    0,
    { type: 'edit', id: first.selected, color: 'Rose', note: 'New note' },
    active,
  )
  assert.deepEqual(edited.highlights, [{ ...add(0, 'New note', 'Rose').draft, id: first.selected }])
  assert.deepEqual((await reload().open(id)).highlights, edited.highlights)
  const removed = await current.annotate(article, id, 0, { type: 'delete', id: first.selected }, active)
  assert.equal(removed.selected, undefined)
  assert.deepEqual(removed.highlights, [])
  assert.deepEqual(record(id), legacy)
  assert.deepEqual(await reload().open(id), original)
})

test('changed URLs, changed passages and stale book IDs cannot reattach highlights to different text', async (t) => {
  const { shelf, bytes } = fixture(t)
  const article = story()
  const { book } = await shelf.annotate(article, undefined, 0, add(), active)
  const before = bytes(book.id)
  const changed = story()
  changed.blocks[1].parts[0].text = 'Different '
  const shortened = { ...article, blocks: article.blocks.slice(1) }
  for (const other of [story('shore'), changed, shortened])
    assert.ok((await shelf.annotate(other, book.id, 0, add(1), active)).error)
  assert.ok((await shelf.annotate(article, randomUUID(), 0, add(1), active)).error)
  assert.deepEqual(bytes(book.id), before)
  const restyled = story()
  restyled.blocks[1].parts = [{ text: restyled.blocks[1].parts.map((p) => p.text).join('') }]
  const added = await shelf.annotate(restyled, book.id, 0, add(1), active)
  assert.equal(added.book.highlightCount, 2)
  assert.deepEqual((await shelf.open(book.id)).article, article)
})

test('an annotation keeps newer progress received during both its read and write', async (t) => {
  const { shelf, reload, protector } = fixture(t)
  const article = story()
  const { book } = await shelf.annotate(article, undefined, 0, add(), active)
  const read = pause(protector, 'unprotect')
  const write = pause(protector, 'protect')
  const pending = shelf.annotate(article, book.id, 0, add(1, 'Follow the ridge'), active)
  await read.started
  shelf.position(book.id, 0.4)
  read.resume()
  await write.started
  shelf.position(book.id, 0.8)
  const flushing = shelf.flush()
  write.resume()
  const result = await pending
  await flushing
  assert.deepEqual(result.book, { ...book, highlightCount: 2, progress: 0.8 })
  assert.deepEqual(await reload().open(book.id), {
    article,
    book: result.book,
    highlights: result.highlights,
  })
  shelf.position(book.id, 0.9)
  await shelf.remove(book.id)
  const replacement = await shelf.save(article, 0.1)
  shelf.position(book.id, 1)
  await shelf.flush()
  assert.deepEqual(await reload().list(), { list: [replacement], unreadable: 0 })
})

test('one failed protected edit preserves the last copy and queued changes in another article', async (t) => {
  const { shelf, reload, bytes, protector } = fixture(t)
  const article = story()
  const first = await shelf.annotate(article, undefined, 0, add(), active)
  const before = bytes(first.book.id)
  protector.protect.mock.mockImplementationOnce(async () => {
    throw new Error('Unavailable')
  })
  const failed = shelf.annotate(article, first.book.id, 0, add(1), active)
  const later = shelf.annotate(story('shore'), undefined, 0.1, add(), active)
  await assert.rejects(failed, /Unavailable/)
  const second = await later
  assert.deepEqual(bytes(first.book.id), before)
  const current = reload()
  assert.deepEqual((await current.open(first.book.id)).highlights, first.highlights)
  assert.deepEqual((await current.open(second.book.id)).highlights, second.highlights)
  assert.equal((await shelf.find(article.url)).highlightCount, 1)
})

test('damaged highlight records stay untouched and do not prevent searching other books', async (t) => {
  const { shelf, reload, bytes, put, record } = fixture(t)
  const good = await shelf.annotate(story('shore'), undefined, 0, add(), active)
  const { book } = await shelf.annotate(story(), undefined, 0, add(), active)
  const saved = record(book.id)
  const invalid = [
    { version: 1 },
    { version: 3 },
    { highlights: undefined },
    { highlights: [null] },
    { highlights: [{ ...saved.highlights[0], endBlock: 5000 }] },
    { highlights: [...saved.highlights, ...saved.highlights] },
  ]
  for (const change of invalid) {
    await put(book.id, { ...saved, ...change })
    const damaged = bytes(book.id)
    await assert.rejects(shelf.open(book.id))
    await assert.rejects(shelf.annotate(story(), book.id, 0, add(1), active))
    assert.deepEqual(await reload().list(), { list: [good.book], unreadable: 1 })
    const { matches } = await shelf.search(search(), active)
    assert.equal(matches.unavailable, 1)
    assert.deepEqual(
      matches.rows.map((row) => row.bookId),
      [good.book.id],
    )
    assert.deepEqual(bytes(book.id), damaged)
  }
})

test('highlight search filters by color, note, quote, site and title, with bounded ordered pages', async (t) => {
  const { shelf, reload, put } = fixture(t)
  await shelf.list()
  const older = randomUUID(),
    newer = randomUUID()
  const marks = Array.from({ length: highlightPageSize + 2 }, (_, i) => ({
    ...add(i, 'Stop ' + i, i % 2 ? 'Sky' : 'Gold').draft,
    id: randomUUID(),
  }))
  const special = { ...add(0, 'Ｍａｐ\n   reference', 'Mint').draft, id: randomUUID() }
  await put(older, { version: 2, time: 1000, article: story(), progress: 0, highlights: marks })
  await put(newer, { version: 2, time: 2000, article: story('shore'), progress: 0, highlights: [special] })
  const library = reload()
  const find = async (...args) => (await library.search(search(...args), active)).matches
  const first = await find()
  const second = await find('', undefined, highlightPageSize)
  assert.equal(first.rows.length, highlightPageSize)
  assert.equal(first.total, marks.length + 1)
  assert.equal(second.offset, highlightPageSize)
  assert.equal(second.total, first.total)
  assert.deepEqual(
    [...first.rows, ...second.rows].map((item) => item.id),
    [special, ...marks].map((item) => item.id),
  )
  assert.deepEqual((await find('map   REFERENCE', 'Mint')).rows, [
    { id: special.id, bookId: newer, color: special.color, quote: 'Cliff trail', note: special.note },
  ])
  assert.equal((await find('cliff TRAIL', 'Gold')).total, marks.filter((m) => m.color === 'Gold').length)
  assert.equal((await find('Cliff trail', 'Rose')).total, 0)
  assert.equal((await find('SHORE.test')).total, 1)
  assert.equal((await find('guide to meadow')).total, marks.length)
  for (const changes of [
    { color: 'Lime' },
    { query: 'a'.repeat(161) },
    { offset: -1 },
    { offset: 1 },
    { offset: 0.1 },
  ]) {
    assert.ok((await library.search({ ...search(), ...changes }, active)).error)
  }
})

test('a superseded search stops between files and never returns partial matches', async (t) => {
  const { shelf, protector } = fixture(t)
  await shelf.annotate(story(), undefined, 0, add(), active)
  await shelf.annotate(story('shore'), undefined, 0, add(), active)
  await shelf.save(story('unmarked'), 0)
  const gate = pause(protector, 'unprotect')
  let current = true
  const pending = shelf.search(search(), () => current)
  await gate.started
  current = false
  gate.resume()
  assert.deepEqual(await pending, {})
  assert.equal(protector.unprotect.mock.callCount(), 1)
  assert.equal((await shelf.search(search(), active)).matches.total, 2)
  assert.equal(protector.unprotect.mock.callCount(), 3)
})
