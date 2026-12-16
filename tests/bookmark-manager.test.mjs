import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BookmarkManager } from '../src/bookmark-manager.ts'
import { defaults } from '../src/shared.ts'
import { loadPrefs } from '../src/store.ts'

const notes = { url: 'https://notes.test/', title: 'Field notes' }
const maps = { url: 'https://maps.test/', title: 'Coastal trails', folder: ['Trips'] }
const html = `<DL><p>
  <DT><A HREF="https://NOTES.test:443">Renamed</A>
  <DT><H3>Trips</H3>
  <DL><p>
    <DT><A HREF="${maps.url}">${maps.title}</A>
    <DT><A HREF="${maps.url}">Duplicate</A>
    <DT><A HREF="file:///guide.pdf">Offline copy</A>
  </DL><p>
</DL><p>`

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-bookmarks-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const input = join(dir, 'input.HTM')
  const output = join(dir, 'output.html')
  const file = join(dir, 'preferences.json')
  const prefs = structuredClone(defaults)
  const changed = t.mock.fn()
  const manager = new BookmarkManager(prefs, changed, file)
  const opened = []
  const context = {
    pickFile: async (save) => (save ? output : input),
    pages: [],
    openTab: (url) => opened.push(url),
  }
  const run = (type, options = {}) => manager.run({ type, ...options }, context)
  return { dir, input, output, file, prefs, changed, manager, opened, context, run }
}

test('import previews are read-only and commit the reviewed snapshot once, with one-step undo', async (t) => {
  const { input, file, manager, prefs, changed, run } = fixture(t)
  manager.toggle(notes.url, notes.title)
  writeFileSync(input, html)
  assert.deepEqual((await run('importFile')).preview, {
    added: 1,
    folders: 1,
    skipped: 1,
    duplicates: 2,
    sample: [maps],
  })
  assert.deepEqual(prefs.bookmarks, [notes])
  assert.deepEqual(loadPrefs(file), prefs)
  assert.equal(manager.starred(maps.url), false)
  assert.equal(changed.mock.callCount(), 1)

  writeFileSync(input, '<DL></DL>')
  assert.ok((await run('commitImport')).message)
  assert.ok((await run('commitImport')).error)
  assert.deepEqual(prefs.bookmarks, [notes, maps])
  assert.deepEqual(prefs.bookmarkFolders, [maps.folder])
  assert.deepEqual(loadPrefs(file), prefs)
  assert.equal(manager.starred(maps.url), true)
  assert.equal(manager.canUndo, true)

  writeFileSync(input, html)
  assert.deepEqual((await run('importFile')).preview, {
    added: 0,
    folders: 0,
    skipped: 1,
    duplicates: 3,
    sample: [],
  })
  assert.ok((await run('commitImport')).error)
  prefs.theme = 'Rose'
  assert.ok((await run('undo')).message)
  assert.deepEqual(loadPrefs(file), { ...defaults, bookmarks: [notes], theme: 'Rose' })
  assert.equal(manager.starred(maps.url), false)
  assert.equal(manager.canUndo, false)
  assert.ok((await run('undo')).error)
  assert.equal(changed.mock.callCount(), 3)
})

test('cancel, panel dismissal and edits invalidate pending previews', async (t) => {
  const { input, file, prefs, manager, run } = fixture(t)
  writeFileSync(input, html)
  assert.ok((await run('importFile')).preview)
  assert.equal((await run('cancelImport')).cancelled, true)
  assert.ok((await run('commitImport')).error)
  assert.ok((await run('importFile')).preview)
  manager.dismiss()
  assert.ok((await run('commitImport')).error)
  assert.equal(existsSync(file), false)
  assert.equal(manager.canUndo, false)
  assert.ok((await run('importFile')).preview)
  manager.toggle(notes.url, notes.title)
  assert.ok((await run('commitImport')).error)
  assert.deepEqual(prefs.bookmarks, [notes])
  assert.deepEqual(loadPrefs(file), prefs)
})

test('exports retain favorites, notes and empty folders without consuming undo', async (t) => {
  const { output, manager, run, changed } = fixture(t)
  const item = { ...maps, favorite: true, note: 'Summer & autumn routes' }
  await run('createFolder', { path: ['Later'] })
  await run('edit', { bookmark: item })
  assert.ok((await run('exportFile')).message)
  assert.equal(changed.mock.callCount(), 2)
  assert.ok((await run('undo')).message)
  assert.equal(manager.starred(item.url), false)

  const fresh = fixture(t)
  fresh.context.pickFile = async () => output
  assert.equal((await fresh.run('importFile')).preview.folders, 2)
  assert.ok((await fresh.run('commitImport')).message)
  assert.deepEqual(fresh.prefs.bookmarks, [item])
  assert.deepEqual(fresh.prefs.bookmarkFolders, [['Later'], maps.folder])
  assert.ok(fresh.manager.toggle(item.url, item.title).message)
  assert.deepEqual(fresh.prefs.bookmarks, [])
  assert.ok((await fresh.run('undo')).message)
  assert.deepEqual(loadPrefs(fresh.file).bookmarks, [item])
})

test('a late file picker cannot replace a newer preview or write after dismissal', async (t) => {
  const { input, output, context, prefs, run, manager } = fixture(t)
  writeFileSync(input, html)
  const stale = Promise.withResolvers()
  context.pickFile = () => stale.promise
  const first = run('importFile')
  context.pickFile = async () => input
  assert.equal((await run('importFile')).preview.added, 2)
  stale.resolve(output)
  assert.equal((await first).cancelled, true)
  assert.ok((await run('commitImport')).message)
  assert.equal(prefs.bookmarks.length, 2)

  const late = Promise.withResolvers()
  context.pickFile = () => late.promise
  const exporting = run('exportFile')
  manager.dismiss()
  late.resolve(output)
  assert.equal((await exporting).cancelled, true)
  assert.equal(existsSync(output), false)
})

test('HTML transfer handles canceled and failed pickers, wrong extensions and unavailable paths', async (t) => {
  const { file, context, changed, run } = fixture(t)
  for (const type of ['importFile', 'exportFile']) {
    context.pickFile = async () => undefined
    assert.equal((await run(type)).cancelled, true)
    context.pickFile = async () => {
      throw new Error('No picker')
    }
    assert.match((await run(type)).error, /picker/i)
    context.pickFile = async () => file
    assert.match((await run(type)).error, /HTML/)
    context.pickFile = async () => join(file, 'absent.html')
    assert.ok((await run(type)).error)
  }
  assert.equal(existsSync(file), false)
  assert.equal(changed.mock.callCount(), 0)
})

test('imports enforce the 16 MiB boundary, UTF-8 decoding and nonempty bookmark content', async (t) => {
  const { input, run, file } = fixture(t)
  writeFileSync(input, html)
  const limit = 16 * 1024 * 1024
  truncateSync(input, limit)
  assert.equal((await run('importFile')).preview.added, 2)
  truncateSync(input, limit + 1)
  assert.match((await run('importFile')).error, /16 MB/)
  assert.ok((await run('commitImport')).error)
  writeFileSync(input, Buffer.concat([Buffer.from(html), Buffer.from([0xff])]))
  assert.match((await run('importFile')).error, /UTF-8/)
  writeFileSync(input, '<title>No links here</title>')
  assert.match((await run('importFile')).error, /No bookmarks/)
  assert.equal(existsSync(file), false)
})

test('failed writes leave preferences, star state, notifications and undo untouched', async (t) => {
  const { dir, input, changed, prefs, context } = fixture(t)
  const folder = join(dir, 'unavailable')
  const file = join(folder, 'prefs.json')
  const manager = new BookmarkManager(prefs, changed, file)
  writeFileSync(input, html)
  assert.ok((await manager.run({ type: 'importFile' }, context)).preview)
  assert.ok((await manager.run({ type: 'commitImport' }, context)).error)
  assert.ok(manager.toggle(notes.url, notes.title).error)
  assert.deepEqual(prefs, defaults)
  assert.equal(manager.starred(notes.url), false)
  assert.equal(manager.canUndo, false)
  assert.equal(changed.mock.callCount(), 0)
  mkdirSync(folder)
  assert.ok(manager.toggle(notes.url, notes.title).message)
  assert.deepEqual(loadPrefs(file).bookmarks, [notes])
  assert.equal(manager.canUndo, true)
  assert.equal(changed.mock.callCount(), 1)
})

test('Private changes and undo stay separate and never invoke a file picker', async (t) => {
  const { context, manager, file, prefs } = fixture(t)
  manager.toggle(notes.url, notes.title)
  const original = readFileSync(file, 'utf8')
  const temporary = structuredClone(defaults)
  const privateManager = new BookmarkManager(temporary, t.mock.fn())
  context.pickFile = t.mock.fn()
  for (const type of ['importFile', 'exportFile', 'commitImport'])
    assert.ok((await privateManager.run({ type }, context)).error)
  assert.equal(context.pickFile.mock.callCount(), 0)
  assert.equal(privateManager.starred(notes.url), false)
  assert.equal(privateManager.canUndo, false)
  assert.ok(privateManager.toggle(maps.url, maps.title).message)
  assert.equal(privateManager.starred(maps.url), true)
  assert.equal(manager.starred(maps.url), false)
  assert.ok((await privateManager.run({ type: 'undo' }, context)).message)
  assert.deepEqual(temporary, defaults)
  assert.deepEqual(prefs.bookmarks, [notes])
  assert.equal(readFileSync(file, 'utf8'), original)
})

test('saveTabs skips home and unsupported pages, preserves existing bookmarks and adds each new URL once', async (t) => {
  const { context, changed, manager, prefs, run } = fixture(t)
  const folder = ['Ideas', 'Later']
  context.pages = [
    { title: 'Home', url: 'https://home.test/', home: true },
    { title: 'Local', url: 'file:///local.html', home: false },
  ]
  assert.ok((await run('saveTabs', { folder })).error)
  manager.toggle(notes.url, notes.title)
  context.pages.push(
    { title: 'Another title', url: notes.url, home: false },
    { title: '  ', url: maps.url, home: false },
    { title: 'Duplicate', url: 'https://MAPS.test', home: false },
    { title: 'A'.repeat(300), url: 'https://trails.test/', home: false },
  )
  assert.ok((await run('saveTabs', { folder: [''] })).error)
  assert.ok((await run('saveTabs', { folder })).message)
  assert.deepEqual(prefs.bookmarks, [
    notes,
    { title: maps.url, url: maps.url, folder },
    { title: 'A'.repeat(256), url: 'https://trails.test/', folder },
  ])
  assert.deepEqual(prefs.bookmarkFolders, [['Ideas'], folder])
  assert.ok((await run('saveTabs', { folder: ['Elsewhere'] })).message)
  assert.equal(changed.mock.callCount(), 2)
  await run('undo')
  assert.deepEqual(prefs.bookmarks, [notes])
  assert.deepEqual(prefs.bookmarkFolders, [])
})

test('openTabs validates the complete selection before opening at most 20 distinct saved pages in order', async (t) => {
  const { context, opened, run, changed } = fixture(t)
  const urls = Array.from({ length: 21 }, (_, i) => 'https://pages.test/' + i)
  context.pages = urls.map((url) => ({ url, title: url, home: false }))
  await run('saveTabs', { folder: [] })
  for (const selection of [null, [], urls[0], [urls[0], maps.url], urls])
    assert.ok((await run('openTabs', { urls: selection })).error)
  assert.deepEqual(opened, [])
  assert.ok((await run('openTabs', { urls: [urls[2], urls[0], urls[2]] })).message)
  assert.deepEqual(opened, [urls[2], urls[0]])
  assert.ok((await run('openTabs', { urls: urls.slice(0, 20) })).message)
  assert.deepEqual(opened.slice(2), urls.slice(0, 20))
  assert.equal(changed.mock.callCount(), 1)
})
