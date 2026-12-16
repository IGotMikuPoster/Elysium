import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bookmarkEdit, folderKey, loadBookmarks, mergeBookmarks } from '../src/bookmark-model.ts'

const empty = { bookmarks: [], bookmarkFolders: [] }
const a = { title: 'A', url: 'https://a.test/' }
const b = { title: 'B', url: 'https://b.test/' }
const c = { title: 'C', url: 'https://c.test/' }

test('flat profiles retain bookmark order, distinct fragments and the first normalized URL', () => {
  const fragment = { ...a, url: a.url + '#start' }
  const raw = {
    bookmarks: [{ title: ' A ', url: 'https://A.test:443' }, b, { ...a, title: 'Again' }, fragment],
  }
  const before = structuredClone(raw)
  assert.deepEqual(loadBookmarks(raw), { bookmarks: [a, b, fragment], bookmarkFolders: [] })
  assert.deepEqual(raw, before)
})

test('migration recovers valid links from damaged metadata, dropping unknown fields and unsafe URLs', () => {
  for (const raw of [null, 1, {}, { bookmarks: 'oops', bookmarkFolders: {} }])
    assert.deepEqual(loadBookmarks(raw), empty)
  const library = loadBookmarks({
    bookmarks: [
      null,
      {},
      { ...a, title: ' ' },
      { ...a, url: 'file:///tmp/test' },
      { ...a, folder: [''], favorite: 'yes', note: [], unrecognized: true },
      { ...b, folder: [' Code ', 'JS'], favorite: true, note: ' Helpful ' },
      { ...c, folder: Array(13).fill('deep') },
    ],
    bookmarkFolders: [[], null, 'Code', ['Code', 'Rust'], [' Code '], [false], [' ']],
  })
  assert.deepEqual(library, {
    bookmarks: [a, { ...b, folder: ['Code', 'JS'], favorite: true, note: 'Helpful' }, c],
    bookmarkFolders: [['Code'], ['Code', 'Rust'], ['Code', 'JS']],
  })
  assert.deepEqual(loadBookmarks(JSON.parse(JSON.stringify(library))), library)
})

test('a legacy address that expands beyond the URL limit survives reload and can still be corrected', () => {
  const link = { ...a, url: a.url + '中'.repeat(2000) }
  const loaded = loadBookmarks({ bookmarks: [link] })
  assert.deepEqual(loadBookmarks(loaded).bookmarks, [link])
  assert.throws(() => bookmarkEdit(empty, { type: 'edit', bookmark: link }), /shorter/)
  assert.deepEqual(bookmarkEdit(loaded, { type: 'edit', original: link.url, bookmark: b }).bookmarks, [b])
  assert.deepEqual(bookmarkEdit(loaded, { type: 'remove', urls: [link.url] }), empty)
})

test('editing inserts at the front, preserves existing order and creates all missing parents', () => {
  const one = bookmarkEdit(empty, { type: 'edit', bookmark: b })
  const two = bookmarkEdit(one, { type: 'edit', bookmark: { ...a, folder: [], favorite: false, note: '' } })
  const edited = bookmarkEdit(two, {
    type: 'edit',
    original: 'https://B.test',
    bookmark: { ...c, folder: [' Work ', 'Read'], note: ' Today ' },
  })
  assert.deepEqual(one, { bookmarks: [b], bookmarkFolders: [] })
  assert.deepEqual(two, { bookmarks: [a, b], bookmarkFolders: [] })
  assert.deepEqual(edited, {
    bookmarks: [a, { ...c, folder: ['Work', 'Read'], note: 'Today' }],
    bookmarkFolders: [['Work'], ['Work', 'Read']],
  })
  for (const original of [undefined, b.url])
    assert.throws(
      () => bookmarkEdit(two, { type: 'edit', original, bookmark: { ...a, url: 'https://A.test:443' } }),
      /already/,
    )
  assert.throws(() => bookmarkEdit(two, { type: 'edit', original: c.url, bookmark: b }), /no longer/)
})

test('edits accept maximum field lengths and reject malformed changes atomically', () => {
  const max = { ...a, title: 'A'.repeat(256), note: 'N'.repeat(500), folder: Array(12).fill('X'.repeat(80)) }
  assert.deepEqual(bookmarkEdit(empty, { type: 'edit', bookmark: max }).bookmarks, [max])
  const library = loadBookmarks({ bookmarks: [a, b] })
  for (const patch of [
    { title: ' ' },
    { title: 5 },
    { title: 'X'.repeat(257) },
    { note: 'X'.repeat(501) },
    { note: true },
    { url: 'javascript:alert(1)' },
    { url: 'https://user:pass@a.test/' },
    { url: 1 },
    { favorite: 'false' },
    { folder: 'Work' },
    { folder: [' '] },
    { folder: ['Line\nBreak'] },
    { folder: [1] },
    { folder: ['X'.repeat(81)] },
    { folder: Array(13).fill('Nested') },
    { folder: new Array(1) },
  ])
    assert.throws(
      () => bookmarkEdit(library, { type: 'edit', original: a.url, bookmark: { ...a, ...patch } }),
      Error,
    )
  for (const cmd of [
    null,
    {},
    { type: 'edit' },
    { type: 'remove', urls: [] },
    { type: 'remove', urls: a.url },
    { type: 'remove', urls: [a.url, c.url] },
    { type: 'move', urls: [a.url], folder: null },
    { type: 'favorite', urls: [a.url], value: 'no' },
    { type: 'favorite', urls: [1], value: true },
  ])
    assert.throws(() => bookmarkEdit(library, cmd), Error)
  assert.deepEqual(library, { bookmarks: [a, b], bookmarkFolders: [] })
})

test('bulk moves, favorites and removal preserve unrelated bookmarks, metadata and empty folders', () => {
  const original = loadBookmarks({ bookmarks: [{ ...a, note: 'Keep' }, b, c] })
  const before = structuredClone(original)
  const urls = ['https://A.test', a.url, c.url]
  const starred = bookmarkEdit(original, { type: 'favorite', urls, value: true })
  const moved = bookmarkEdit(starred, { type: 'move', urls, folder: ['A', 'B'] })
  const unstarred = bookmarkEdit(moved, { type: 'favorite', urls, value: false })
  const home = bookmarkEdit(unstarred, { type: 'move', urls, folder: [] })
  const removed = bookmarkEdit(home, { type: 'remove', urls })
  assert.deepEqual(original, before)
  assert.deepEqual(starred.bookmarks, [{ ...a, note: 'Keep', favorite: true }, b, { ...c, favorite: true }])
  assert.deepEqual(moved.bookmarks, [
    { ...a, note: 'Keep', favorite: true, folder: ['A', 'B'] },
    b,
    { ...c, favorite: true, folder: ['A', 'B'] },
  ])
  assert.deepEqual(home.bookmarks, before.bookmarks)
  assert.deepEqual(removed, { bookmarks: [b], bookmarkFolders: [['A'], ['A', 'B']] })
})

test('folder keys distinguish nested paths and literal separators', () => {
  assert.equal(folderKey(), folderKey([]))
  assert.notEqual(folderKey(['A/B']), folderKey(['A', 'B']))
  assert.notEqual(folderKey(['A,B']), folderKey(['A', 'B']))
  const library = bookmarkEdit(empty, { type: 'createFolder', path: ['A', 'B'] })
  assert.deepEqual(library.bookmarkFolders, [['A'], ['A', 'B']])
  for (const cmd of [
    { type: 'createFolder', path: [' A '] },
    { type: 'createFolder', path: [] },
    { type: 'renameFolder', path: ['A'], name: ' ' },
    { type: 'removeFolder', path: [] },
    { type: 'removeFolder', path: ['B'] },
    { type: 'renameFolder', path: ['B'], name: 'C' },
  ])
    assert.throws(() => bookmarkEdit(library, cmd), /folder/i)
})

test('folder renames cascade, removing a subtree moves its entire contents up to the parent', () => {
  const other = { ...c, folder: ['Work/Docs'] }
  const library = loadBookmarks({
    bookmarkFolders: [
      ['Work', 'Docs', 'Empty'],
      ['Work', 'Other'],
    ],
    bookmarks: [
      { ...a, folder: ['Work', 'Docs'], favorite: true },
      { ...b, folder: ['Work', 'Docs', 'Sub'] },
      other,
    ],
  })
  const before = structuredClone(library)
  const rename = { type: 'renameFolder', path: ['Work', 'Docs'], name: ' Articles ' }
  assert.throws(() => bookmarkEdit(library, { ...rename, name: 'Other' }), /already/)
  const renamed = bookmarkEdit(library, rename)
  assert.deepEqual(
    renamed.bookmarks.map((entry) => entry.folder),
    [['Work', 'Articles'], ['Work', 'Articles', 'Sub'], ['Work/Docs']],
  )
  assert.deepEqual(renamed.bookmarkFolders[2], ['Work', 'Articles', 'Empty'])
  const removed = bookmarkEdit(renamed, { type: 'removeFolder', path: ['Work', 'Articles'] })
  assert.deepEqual(removed, {
    bookmarks: [{ ...a, favorite: true, folder: ['Work'] }, { ...b, folder: ['Work'] }, other],
    bookmarkFolders: [['Work'], ['Work', 'Other'], ['Work/Docs']],
  })
  const home = bookmarkEdit(removed, { type: 'removeFolder', path: ['Work'] })
  assert.deepEqual(home.bookmarks, [{ ...a, favorite: true }, b, other])
  assert.deepEqual(library, before)
})

test('merge keeps existing metadata and incoming order, preserving empty folders and rejecting invalid imports', () => {
  const existing = { ...a, favorite: true, note: 'Keep' }
  const library = loadBookmarks({ bookmarks: [existing] })
  const incoming = {
    bookmarks: [
      { ...a, url: 'https://A.test', title: 'Replace' },
      { ...c, folder: ['A', 'C'] },
      b,
      { ...b, title: 'Later' },
    ],
    bookmarkFolders: [['A', 'B'], ['A'], []],
  }
  const before = structuredClone(incoming)
  const merged = mergeBookmarks(library, incoming)
  assert.deepEqual(merged, {
    bookmarks: [existing, { ...c, folder: ['A', 'C'] }, b],
    bookmarkFolders: [['A'], ['A', 'B'], ['A', 'C']],
  })
  assert.deepEqual(mergeBookmarks(merged, incoming), merged)
  assert.deepEqual(incoming, before)
  assert.throws(() => mergeBookmarks(library, { ...incoming, bookmarks: [b, null] }), /address/)
  assert.deepEqual(library.bookmarks, [existing])
})

test(
  'large imports and bulk edits count unique entries and preserve oversized old libraries',
  { timeout: 10000 },
  () => {
    const bookmarks = Array.from({ length: 20001 }, (_, i) => ({ title: 'Link', url: 'https://a.test/' + i }))
    const bookmarkFolders = Array.from({ length: 2001 }, (_, i) => ['Folder ' + i])
    const old = loadBookmarks({ bookmarks, bookmarkFolders })
    assert.equal(old.bookmarks.length, 20001)
    assert.equal(old.bookmarkFolders.length, 2001)
    const reduced = bookmarkEdit(old, { type: 'remove', urls: [bookmarks[0].url] })
    const full = bookmarkEdit(reduced, { type: 'removeFolder', path: bookmarkFolders[0] })
    const merged = mergeBookmarks(full, full)
    assert.equal(merged.bookmarks.length, 20000)
    assert.equal(merged.bookmarkFolders.length, 2000)
    const stars = bookmarkEdit(full, {
      type: 'favorite',
      urls: full.bookmarks.map((entry) => entry.url),
      value: true,
    })
    assert.ok(stars.bookmarks.every((entry) => entry.favorite))
    for (const library of [old, full]) {
      assert.throws(() => bookmarkEdit(library, { type: 'edit', bookmark: a }), /20,000/)
      assert.throws(() => mergeBookmarks(library, { ...empty, bookmarks: [a] }), /20,000/)
      assert.throws(
        () => bookmarkEdit(library, { type: 'move', urls: [bookmarks[2].url], folder: ['new'] }),
        /2,000/,
      )
      assert.throws(() => mergeBookmarks(library, { ...empty, bookmarkFolders: [['new']] }), /2,000/)
    }
  },
)
