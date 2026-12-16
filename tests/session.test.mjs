import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionStore, readCatalog, parseLayouts, spaceName } from '../src/sessions.ts'

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-tabs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('Spaces start with restore off, reject reserved IDs and normalize names', (t) => {
  const dir = profile(t)
  const base = readCatalog(dir, 'Rose')
  assert.equal(base.restore, false)
  assert.equal(base.spaces[0].theme, 'Rose')
  assert.equal(spaceName('  My   projects '), 'My projects')
  assert.equal(spaceName('a'.repeat(33)), '')
  assert.equal(spaceName('bad\u202ename'), '')
  writeFileSync(
    join(dir, 'spaces.json'),
    JSON.stringify({
      ...base,
      current: 'private',
      spaces: [...base.spaces, ...base.spaces, { ...base.spaces[0], id: 'private' }],
    }),
  )
  assert.deepEqual(readCatalog(dir, 'Graphite'), base)
})
test('Space timers load only supported numeric delays and otherwise stay off', (t) => {
  const dir = profile(t)
  const base = readCatalog(dir, 'Forest')
  for (const delay of [0, 15, 30, 60, 120, '15', true, null, 2, -15, 150]) {
    const spaces = [{ ...base.spaces[0], sleepMinutes: delay }]
    writeFileSync(join(dir, 'spaces.json'), JSON.stringify({ ...base, spaces }))
    assert.equal(
      readCatalog(dir, 'Forest').spaces[0].sleepMinutes ?? 0,
      [15, 30, 60, 120].includes(delay) ? delay : 0,
    )
  }
})
test('restored layouts only reference validated local pages', (t) => {
  const catalog = readCatalog(profile(t), 'Forest')
  const good = { id: 1, url: 'https://example.test/' }
  const bad = { id: 2, url: 'file:///test' }
  const layouts = [
    { id: 'private', pages: [good] },
    {
      id: 'personal',
      active: 22,
      split: { ids: [1, 3], ratio: 0.91 },
      pages: [
        bad,
        good,
        good,
        { id: 3, url: '', pinned: true, parent: 1, position: { x: 10, y: 15 } },
        { id: 4, url: '', parent: 7, position: { x: 1e10, y: 0 } },
      ],
    },
  ]
  const read = () => parseLayouts(JSON.stringify({ version: 1, layouts }), catalog)
  const [clean] = read()
  assert.equal(read().length, 1)
  assert.deepEqual(
    clean.pages.map((p) => p.id),
    [3, 1, 4],
  )
  assert.equal(clean.pages[0].parent, 1)
  assert.equal(clean.pages[2].parent, undefined)
  assert.equal(clean.pages[2].position, undefined)
  assert.deepEqual(clean.pages[0].position, { x: 10, y: 15 })
  assert.equal(clean.active, 3)
  assert.equal(clean.split.ratio, 0.72)
  layouts[1].split.ids = [1, 1]
  assert.equal(read()[0].split, null)
  assert.throws(() => parseLayouts('{}', catalog))
})
test('disabling restore prevents queued writes from recreating a session', async (t) => {
  const dir = profile(t)
  const ready = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const store = new SessionStore(
    dir,
    {
      protect: async (data) => {
        ready.resolve(data)
        await finish.promise
        return Buffer.from('protected')
      },
    },
    () => {},
  )
  const pending = store.flush([
    { id: 'private', pages: [] },
    { id: 'personal', pages: [] },
  ])
  const data = await ready.promise
  assert.deepEqual(
    JSON.parse(data).layouts.map((group) => group.id),
    ['personal'],
  )
  store.forget()
  finish.resolve()
  await pending
  assert.equal(existsSync(join(dir, 'tabs.session')), false)
})
