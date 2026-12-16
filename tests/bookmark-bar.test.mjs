import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BookmarkManager } from '../src/bookmark-manager.ts'
import { reorderFavorites } from '../src/bookmark-model.ts'
import { defaults } from '../src/shared.ts'
import { loadPrefs } from '../src/store.ts'
import { showsBookmarks, panes } from '../src/workspace.ts'

function library() {
  const prefs = structuredClone(defaults)
  prefs.bookmarkFolders = [['Notes']]
  prefs.bookmarks = Array.from({ length: 104 }, (_, i) => ({
    title: 'Site ' + i,
    url: 'https://notes.test/' + i,
    folder: ['Notes'],
    note: 'Draft ' + i,
    ...(i % 2 === 0 ? { favorite: true } : {}),
  }))
  return prefs
}

test('bar previews stay bounded, omit notes and match the six shortcut favorites', () => {
  const prefs = library()
  const manager = new BookmarkManager(prefs, () => {})
  const { favorites, count, favorite } = manager.bar(prefs.bookmarks[102].url)
  assert.equal(favorites.length, 32)
  assert.equal(count, 52)
  assert.equal(favorite, true)
  assert.equal(manager.bar(prefs.bookmarks[101].url).favorite, false)
  assert.deepEqual(favorites[0], { title: 'Site 0', url: 'https://notes.test/0' })
  assert.deepEqual(manager.favoriteLinks, favorites.slice(0, 6))
})

test('reorder puts the requested favorite in the target slot and leaves other bookmarks in place', () => {
  const prefs = library()
  const original = structuredClone(prefs)
  const { bookmarks: items } = prefs
  for (const [from, to] of [
    [0, 102],
    [40, 0],
    [4, 2],
    [8, 8],
  ]) {
    const next = reorderFavorites(prefs, items[from].url, items[to].url)
    assert.equal(next.bookmarks[to], items[from])
    assert.equal(next.bookmarks.length, items.length)
    assert.deepEqual(new Set(next.bookmarks), new Set(items))
    for (let i = 1; i < items.length; i += 2) assert.equal(next.bookmarks[i], items[i])
    assert.equal(next.bookmarkFolders, prefs.bookmarkFolders)
  }
  assert.throws(() => reorderFavorites(prefs, items[0].url, items[1].url))
  assert.throws(() => reorderFavorites(prefs, 'https://missing.test/', items[2].url))
  assert.deepEqual(prefs, original)
})

test('favoriting preserves names, folders and notes and integrates with library undo', async () => {
  const prefs = library()
  const manager = new BookmarkManager(prefs, () => {})
  const original = structuredClone(prefs)
  const item = prefs.bookmarks[1]
  assert.ok(manager.setFavorite(item.url, true, 'Use a different title').message)
  assert.deepEqual(prefs.bookmarks[1], { ...item, favorite: true })
  assert.deepEqual(manager.setFavorite(item.url, true), {})
  assert.ok(manager.reorder(item.url, prefs.bookmarks[0].url).message)
  assert.equal(manager.favoriteLinks[0].url, item.url)
  assert.ok((await manager.run({ type: 'undo' }, {})).message)
  assert.equal(manager.favoriteLinks[1].url, item.url)
  assert.ok(manager.setFavorite(item.url, false).message)
  assert.deepEqual(prefs, original)
  const fresh = 'https://fresh.test/'
  assert.ok(manager.setFavorite(fresh, true).error)
  assert.ok(manager.setFavorite('file:///file', true, 'File').error)
  assert.ok(manager.setFavorite(fresh, 'yes', 'Page').error)
  assert.ok(manager.setFavorite(fresh, true, 'New article').message)
  assert.deepEqual(manager.favoriteLinks[0], { url: fresh, title: 'New article' })
  assert.ok((await manager.run({ type: 'undo' }, {})).message)
  assert.deepEqual(prefs, original)
})

test('settings handle legacy profiles and ignore malformed modes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-bar-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'preferences.json')
  for (const mode of [undefined, null, 42, '', 'off', 'home', 'always', 'invisible', {}, ['always']]) {
    writeFileSync(file, JSON.stringify({ bookmarkBar: mode, clock: false }))
    const prefs = loadPrefs(file)
    assert.equal(prefs.bookmarkBar, ['home', 'always'].includes(mode) ? mode : 'off')
    assert.equal(prefs.clock, false)
  }
})

test('bar visibility follows full screen, the focused page, panels and standalone new tabs', () => {
  for (const mode of ['off', 'home', 'always']) {
    assert.equal(showsBookmarks(mode, true, false, null, false), mode !== 'off')
    assert.equal(showsBookmarks(mode, true, true, null, false), mode === 'always')
    assert.equal(showsBookmarks(mode, false, false, 'find', false), mode === 'always')
    assert.equal(showsBookmarks(mode, false, true, 'bar', false), true)
    assert.equal(showsBookmarks(mode, false, true, 'bar', true), false)
    assert.equal(showsBookmarks(mode, true, false, 'themes', false), false)
  }
})

test('the 34 DIP bar reserves the same space across rails, split ratios and Find', () => {
  for (const side of ['left', 'right']) {
    const rail = { vertical: true, compact: false, side, width: 220 }
    for (const finding of [false, true]) {
      for (const split of [null, { ratio: 0.39, ids: [1, 2] }]) {
        const before = panes(1013, 612, finding, split, rail)
        const after = panes(1013, 612, finding, split, rail, true)
        assert.deepEqual(
          after,
          before.map((rect) => ({ ...rect, y: rect.y + 34, height: rect.height - 34 })),
        )
        for (const rect of panes(1013, 24, finding, split, rail, true)) assert.equal(rect.height, 0)
      }
    }
  }
})
