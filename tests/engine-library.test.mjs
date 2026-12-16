import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changeEngines } from '../src/engine-library.ts'
import { loadPrefs } from '../src/store.ts'
import { defaults, navigateTo } from '../src/shared.ts'
import { suggestions } from '../src/suggestions.ts'

const draft = { name: 'Orion', alias: 'OR-4', template: 'https://orion.test/?lang=en&s=%s' }
const save = { type: 'save', draft }
const add = changeEngines(defaults, save)
const preferred = changeEngines(add.next, { type: 'default', id: add.id }).next
const custom = preferred.customEngines
const find = (value, settings = preferred) =>
  suggestions(
    value,
    {
      space: 'personal',
      active: 1,
      tabs: [],
      prefs: { ...defaults, ...settings },
    },
    { history: [], otherTabs: [] },
  )

test('custom changes return a new library without mutating saved settings', () => {
  assert.match(add.id, /^custom-/)
  assert.equal(add.next.engine, 'Google')
  assert.deepEqual(defaults.customEngines, [])
  assert.equal(custom[0].alias, '!or-4')
  const edit = changeEngines(preferred, { ...save, id: add.id, draft: { ...draft, name: 'Night sky' } })
  assert.equal(edit.next.customEngines[0].name, 'Night sky')
  assert.equal(edit.next.engine, add.id)
  assert.equal(edit.id, add.id)
  assert.equal(custom[0].name, 'Orion')
  const remove = { type: 'remove', id: add.id }
  assert.deepEqual(changeEngines(preferred, remove).next, { engine: 'Google', customEngines: [] })
  const alternative = changeEngines(preferred, { type: 'default', id: 'Wikipedia' }).next
  assert.deepEqual(changeEngines(alternative, remove).next, { engine: 'Wikipedia', customEngines: [] })
})

test('engine changes reject malformed requests, stale identifiers, duplicates and built-in edits', () => {
  for (const request of [
    null,
    {},
    { type: 'default', id: 'constructor' },
    { type: 'default', id: add.id },
    { type: 'remove', id: 'DuckDuckGo' },
    { type: 'remove', id: add.id },
    { type: 'save' },
    { ...save, draft: { ...draft, template: 'https://orion.test/' + '星'.repeat(1900) + '?q=%s' } },
    { ...save, id: 'YouTube' },
    { ...save, id: add.id },
    { ...save, draft: { ...draft, template: 'http://orion.test/?q=%s' } },
  ]) {
    assert.ok(changeEngines(defaults, request).error, JSON.stringify(request))
  }
  assert.ok(changeEngines(preferred, save).error)
  assert.equal(custom.length, 1)
})

test('stored defaults survive a valid restart and ignore damaged custom entries', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-engine-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'preferences.json')
  const read = (settings) => {
    writeFileSync(file, JSON.stringify(settings))
    return loadPrefs(file)
  }
  assert.equal(read({ engine: 'Brave' }).engine, 'Brave')
  assert.deepEqual(read(preferred), { ...defaults, ...preferred })
  assert.deepEqual(read({ ...preferred, customEngines: [null, ...custom, ...custom] }).customEngines, custom)
  const damaged = read({
    ...preferred,
    customEngines: [{ ...custom[0], template: 'https://orion.test/no-query' }],
    glow: false,
  })
  assert.equal(damaged.engine, 'Google')
  assert.deepEqual(damaged.customEngines, [])
  assert.equal(damaged.glow, false)
})

test('typed shortcuts agree with direct navigation, retain default and never fall back for unknown aliases', () => {
  for (const query of ['!or-4', '!', '!unknown words', '!o words', '!wrong.example', '!g ', '!g! %']) {
    assert.equal(navigateTo(query, add.id, custom), null)
    assert.ok(find(query).every((item) => item.kind === 'prefix'))
  }
  for (const query of [
    '!Or-4 hello / 世界',
    'two words & #',
    '!w Kepler',
    '!g Orion',
    'https://orion.test/a',
  ]) {
    assert.equal(find(query)[0].value, navigateTo(query, add.id, custom))
  }
  assert.equal(find('!or-4 url.test')[0].value, 'https://orion.test/?lang=en&s=url.test')
  assert.equal(find('url.test')[0].value, 'https://url.test/')
  assert.equal(find('two words')[0].caption, 'Search Orion · orion.test')
  assert.equal(find('= 7*8')[0].kind, 'answer')
  assert.equal(preferred.engine, add.id)
  assert.deepEqual(find('!or-4 moon', defaults), [])
})

test('exact shortcuts sort first without hiding longer matches in the picker', () => {
  const extended = changeEngines(preferred, { ...save, draft: { ...draft, alias: 'or', name: 'Atlas' } }).next
  assert.deepEqual(
    find('!or', extended).map((row) => row.value),
    ['!or ', '!or-4 '],
  )
  assert.match(find('!or hello', extended)[0].caption, /Atlas/)
  assert.match(find('!or-4 hello', extended)[0].caption, /Orion/)
  assert.equal(find('!', extended).length, 9)
})
