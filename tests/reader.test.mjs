import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { articleFrom, maxArticleChars, minutes, readerSettings } from '../src/reading.ts'
import { Shelf } from '../src/shelf.ts'
import { defaultReader } from '../src/shared.ts'
import { loadPrefs } from '../src/store.ts'

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-reading-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return dir
}

// Model the OS protection boundary with opaque handles. Only this test fixture knows the contents.
function fixture(t) {
  const dir = profile(t)
  const folder = join(dir, 'reading')
  const path = (id) => join(folder, id + '.article')
  const entries = new Map()
  const protector = {
    async protect(text) {
      const handle = randomUUID()
      entries.set(handle, text)
      return Buffer.from(handle)
    },
    async unprotect(bytes) {
      const text = entries.get(bytes.toString())
      if (!text) throw new Error('Unreadable file')
      return text
    },
  }
  const reload = () => new Shelf(dir, protector, assert.fail)
  return { folder, path, protector, reload, shelf: reload() }
}

const story = (path = 'night-sky') => ({
  url: 'https://reader.test/' + path,
  title: 'The northern sky',
  author: 'A. Observer',
  blocks: [
    { kind: 'heading', parts: [{ text: 'At dusk' }] },
    {
      kind: 'paragraph',
      parts: [
        { text: 'Look for Mars. '.repeat(24) },
        { text: 'See the map.', href: 'https://maps.test/', style: 'bold' },
      ],
    },
  ],
  words: 77,
})

test('Reader settings validate all fields and survive preference loading', (t) => {
  const file = join(profile(t), 'preferences.json')
  const custom = { font: 'Sans', tone: 'Paper', width: 'Wide', size: 30 }
  writeFileSync(file, JSON.stringify({ reader: { ...custom, unused: true } }))
  assert.deepEqual(loadPrefs(file).reader, custom)
  const compact = { ...defaultReader, width: 'Narrow', tone: 'Night', size: 16 }
  assert.deepEqual(readerSettings(compact), compact)
  for (const field of [
    { font: 'Other' },
    { tone: 'Blue' },
    { width: 700 },
    { size: 15 },
    { size: 31 },
    { size: 18.5 },
    { size: '22' },
  ]) {
    assert.equal(readerSettings({ ...custom, ...field }), undefined)
  }
  writeFileSync(file, JSON.stringify({ reader: { ...custom, size: 0 }, theme: 'Rose' }))
  const restored = loadPrefs(file)
  assert.deepEqual(restored.reader, defaultReader)
  assert.equal(restored.theme, 'Rose')
})

test('article conversion rebuilds only supported blocks, styles and web links', () => {
  const supplied = story()
  const raw = {
    ...supplied,
    title: '  ' + supplied.title + ' ',
    author: ' ' + supplied.author + ' ',
    words: 0,
    html: 'unneeded',
  }
  raw.blocks.push({
    kind: 'quote',
    parts: [{ text: 'A quote', style: 'color', href: 'file:///notes', extra: true }],
  })
  raw.blocks.push({ kind: 'paragraph', parts: [{ text: '  ' }] })
  const expected = story()
  expected.blocks.push({ kind: 'quote', parts: [{ text: 'A quote' }] })
  expected.words += 2
  assert.deepEqual(articleFrom(raw, supplied.url), expected)
  assert.equal(articleFrom({ ...raw, title: '  ' }).title, 'reader.test')
  assert.equal(articleFrom({ ...raw, author: 'x'.repeat(200) }).author.length, 160)
  assert.equal(articleFrom({ ...raw, title: 'x'.repeat(400) }).title.length, 320)
  assert.equal(minutes(1), 1)
  assert.equal(minutes(225), 1)
  assert.equal(minutes(226), 2)
})

test('article conversion rejects mismatched pages, malformed content and oversized snapshots', () => {
  const raw = story()
  assert.equal(articleFrom(raw, 'https://reader.test/elsewhere'), undefined)
  const parts = (text) => [{ kind: 'paragraph', parts: [{ text }] }]
  for (const change of [
    { url: 'file:///notes' },
    { author: null },
    { title: 23 },
    { blocks: null },
    { blocks: [null] },
    { blocks: parts('brief') },
    { blocks: parts(' '.repeat(300)) },
    { blocks: parts(123) },
    { blocks: [{ kind: 'unknown', parts: raw.blocks[1].parts }] },
    { blocks: parts('x'.repeat(maxArticleChars + 1)) },
    { blocks: Array(4001).fill(raw.blocks[0]) },
    { blocks: [{ kind: 'paragraph', parts: Array(12001).fill({ text: 'ok ' }) }] },
    {
      blocks: [
        {
          kind: 'paragraph',
          parts: Array(32).fill({ text: 'Read more ', href: 'https://reader.test/' + 'a'.repeat(10000) }),
        },
      ],
    },
  ])
    assert.equal(articleFrom({ ...raw, ...change }), undefined)
})

test('invalid starting progress is rejected before a snapshot can be recorded', async (t) => {
  const { shelf, folder } = fixture(t)
  await shelf.list()
  for (const progress of [NaN, Infinity, -0.1, 1.1, null, '0.5']) {
    await assert.rejects(async () => shelf.save(story(), progress))
  }
  assert.deepEqual((await shelf.list()).list, [])
  assert.deepEqual(readdirSync(folder), [])
})

test('concurrent saves keep one protected copy per URL, preserve metadata and restore progress', async (t) => {
  const { shelf, reload, folder, path, protector } = fixture(t)
  const article = story()
  const [book, duplicate] = await Promise.all([shelf.save(article, 0.2), shelf.save(article, 0)])
  assert.deepEqual(duplicate, book)
  assert.deepEqual(readdirSync(folder), [book.id + '.article'])
  const persisted = readFileSync(path(book.id))
  assert.deepEqual(JSON.parse(await protector.unprotect(persisted)).article, article)
  for (const field of [article.title, article.author, article.url, article.blocks[1].parts[0].text])
    assert.ok(!persisted.includes(field))
  shelf.position(book.id, 0.6)
  for (const value of [-1, 1.1, NaN, Infinity, '0.5']) shelf.position(book.id, value)
  assert.equal((await shelf.find(article.url)).progress, 0.6)
  await shelf.flush()
  const reopened = reload()
  const expected = { ...book, progress: 0.6 }
  assert.deepEqual(await reopened.open(book.id), { article, book: expected })
  assert.deepEqual(await reopened.list(), { list: [expected], unreadable: 0 })
})

test('progress arriving during protection is retained, and deletion cancels queued writes', async (t) => {
  const { shelf, reload, protector, folder } = fixture(t)
  const { id } = await shelf.save(story(), 0)
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const protect = protector.protect
  protector.protect = async (text) => {
    started.resolve()
    await release.promise
    return protect(text)
  }
  shelf.position(id, 0.3)
  const first = shelf.flush()
  await started.promise
  shelf.position(id, 0.75)
  const second = shelf.flush()
  release.resolve()
  await Promise.all([first, second])
  assert.equal((await reload().open(id)).book.progress, 0.75)
  shelf.position(id, 1)
  await Promise.all([shelf.remove(id), shelf.flush()])
  await assert.rejects(shelf.open(id))
  assert.deepEqual((await reload().list()).list, [])
  assert.deepEqual(readdirSync(folder), [])
})

test('listing is newest first and only the selected book is removed', async (t) => {
  const { shelf, reload, path, protector } = fixture(t)
  await shelf.list()
  const older = randomUUID()
  const newer = randomUUID()
  for (const [id, time, progress] of [
    [newer, 200, 1],
    [older, 100, 0],
  ]) {
    const data = { version: 1, article: story(id), time, progress }
    writeFileSync(path(id), await protector.protect(JSON.stringify(data)))
  }
  const reopened = reload()
  assert.deepEqual(
    (await reopened.list()).list.map((book) => book.id),
    [newer, older],
  )
  await reopened.remove(newer)
  await reopened.remove(newer)
  assert.deepEqual(
    (await reload().list()).list.map((book) => book.id),
    [older],
  )
})

test('damaged saves are counted without changing unrelated files or hiding readable articles', async (t) => {
  const { shelf, reload, folder, path, protector } = fixture(t)
  const book = await shelf.save(story(), 0.3)
  const data = { version: 1, article: story('other'), progress: 0, time: Date.now() }
  const invalid = [{ version: 2 }, { article: null }, { progress: -1 }, { time: 0 }]
  for (const change of invalid) {
    writeFileSync(path(randomUUID()), await protector.protect(JSON.stringify({ ...data, ...change })))
  }
  const damaged = path(randomUUID())
  writeFileSync(damaged, 'unreadable')
  writeFileSync(join(folder, 'notes.txt'), 'unrelated')
  assert.deepEqual(await reload().list(), { list: [book], unreadable: invalid.length + 1 })
  assert.equal(readFileSync(damaged, 'utf8'), 'unreadable')
})

test('protection failures preserve the previous file and pending progress can be retried', async (t) => {
  const { shelf, reload, path, protector } = fixture(t)
  const book = await shelf.save(story(), 0.1)
  const before = readFileSync(path(book.id))
  const protect = protector.protect
  protector.protect = async () => {
    throw new Error('Protection unavailable')
  }
  await assert.rejects(shelf.save(story('second'), 0), /Protection unavailable/)
  shelf.position(book.id, 0.4)
  await assert.rejects(shelf.flush(), /Protection unavailable/)
  assert.deepEqual(readFileSync(path(book.id)), before)
  assert.deepEqual((await reload().list()).list, [book])
  protector.protect = protect
  await shelf.flush()
  assert.equal((await reload().open(book.id)).book.progress, 0.4)
})

test('one file lost after indexing does not prevent progress saves for other articles', async (t) => {
  const { shelf, reload, path } = fixture(t)
  const first = await shelf.save(story(), 0)
  const second = await shelf.save(story('second'), 0)
  writeFileSync(path(first.id), 'unreadable')
  shelf.position(first.id, 0.3)
  shelf.position(second.id, 0.7)
  await assert.rejects(shelf.flush())
  assert.equal((await reload().open(second.id)).book.progress, 0.7)
  assert.equal(readFileSync(path(first.id), 'utf8'), 'unreadable')
})
