import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { changeThemes } from '../src/theme-library.ts'
import { readCatalog, parseLayouts } from '../src/sessions.ts'

const space = { id: 'personal', icon: 'Orbit', name: 'Personal', theme: 'Forest' }
const other = { ...space, id: 'code', name: 'Dev', theme: 'Graphite' }
const initial = { spaces: [space, other], customThemes: [] }
const draft = { name: 'Lighthouse', base: '#111516', accent: '#998877', glow: '#665544' }
const create = () => changeThemes(initial, 'personal', { type: 'save', draft })
function profile(t, data) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-themes-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'spaces.json'), JSON.stringify(data))
  return readCatalog(dir, 'Rose')
}

test('library changes are staged, assign only the active Space, and update a shared palette by ID', () => {
  const created = create()
  const id = created.customThemes[0].id
  assert.deepEqual(initial, {
    spaces: [
      { ...space, theme: 'Forest' },
      { ...other, theme: 'Graphite' },
    ],
    customThemes: [],
  })
  assert.deepEqual(created.spaces, [{ ...space, theme: id }, other])
  const shared = changeThemes(created, 'code', { type: 'apply', theme: id })
  const next = changeThemes(shared, 'code', { type: 'save', id, draft: { ...draft, name: 'Night pier' } })
  assert.deepEqual(
    next.spaces.map((item) => item.theme),
    [id, id],
  )
  assert.equal(next.customThemes.length, 1)
  assert.equal(next.customThemes[0].name, 'Night pier')
  assert.equal(shared.customThemes[0].name, 'Lighthouse')
  const gone = changeThemes(next, 'personal', { type: 'remove', id })
  assert.deepEqual(
    gone.spaces.map((item) => item.theme),
    ['Amethyst', 'Amethyst'],
  )
  assert.deepEqual(gone.customThemes, [])
  assert.equal(next.customThemes.length, 1)
})

test('stale requests cannot modify another theme or assign an unknown ID', () => {
  const lib = create()
  const id = lib.customThemes[0].id
  const snapshot = structuredClone(lib)
  for (const request of [
    null,
    {},
    { type: 'apply', theme: 'Lighthouse' },
    { type: 'remove', id },
    { type: 'save', id, draft },
    { type: 'save', id: null, draft },
    { type: 'save', draft: { ...draft, base: 'red' } },
  ]) {
    assert.ok(changeThemes(lib, 'code', request).error)
  }
  assert.ok(changeThemes(lib, 'unknown', { type: 'apply', theme: id }).error)
  assert.deepEqual(lib, snapshot)
})

test('Private removal returns the current Space to Graphite', () => {
  const priv = { customThemes: [], spaces: [{ ...space, id: 'private', theme: 'Graphite' }] }
  const created = changeThemes(priv, 'private', { type: 'save', draft })
  const cleared = changeThemes(created, 'private', { type: 'remove', id: created.spaces[0].theme })
  assert.deepEqual(cleared, priv)
})

test('an old catalog needs no migration and a malformed palette never hides a Space or its restored tabs', (t) => {
  const legacy = { spaces: [space, other], current: 'code', restore: true }
  assert.deepEqual(profile(t, legacy), { ...legacy, customThemes: [] })
  const created = create()
  const withThemes = { ...legacy, ...created }
  assert.deepEqual(profile(t, withThemes), withThemes)
  const read = profile(t, {
    ...withThemes,
    current: 'personal',
    customThemes: [{ ...created.customThemes[0], base: 'invalid' }],
  })
  assert.deepEqual(read.spaces, [{ ...space, theme: 'Amethyst' }, other])
  assert.equal(read.current, 'personal')
  assert.equal(read.restore, true)
  const session = {
    version: 1,
    layouts: [{ id: 'personal', pages: [{ id: 7, url: 'https://example.test/' }] }],
  }
  assert.equal(parseLayouts(JSON.stringify(session), read)[0].pages[0].id, 7)
})

test('bad Space entries leave unrelated valid palettes intact', (t) => {
  const { customThemes } = create()
  for (const spaces of [undefined, {}, [], [null, { id: 'private' }]]) {
    const read = profile(t, { spaces, customThemes })
    assert.equal(read.spaces[0].theme, 'Rose')
    assert.deepEqual(read.customThemes, customThemes)
  }
})
