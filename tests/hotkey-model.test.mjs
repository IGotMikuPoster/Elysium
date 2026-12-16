import assert from 'node:assert/strict'
import test from 'node:test'
import {
  binding,
  checkBinding,
  hotkeyDefaults,
  hotkeyFor,
  hotkeyGroups,
  hotkeyNames,
  keyLabel,
  readHotkeys,
  recordKey,
  validHotkeys,
} from '../src/hotkey-model.ts'

const ids = Object.keys(hotkeyDefaults)

test('all 30 tools appear exactly once, with unique default bindings and six optional actions', () => {
  assert.equal(ids.length, 30)
  assert.deepEqual(hotkeyGroups.flatMap((group) => group.ids).sort(), [...ids].sort())
  assert.deepEqual(Object.keys(hotkeyNames).sort(), [...ids].sort())
  assert.equal(new Set(Object.values(hotkeyNames)).size, ids.length)
  assert.deepEqual(
    ids.filter((id) => !binding({}, id)),
    ['blocker', 'wallpaper', 'engines', 'duplicate', 'switcher', 'previousTab'],
  )
  assert.equal(validHotkeys({}), true)
  assert.equal(validHotkeys(hotkeyDefaults), true)
  assert.deepEqual(readHotkeys(hotkeyDefaults), {})
  assert.equal(hotkeyFor({}, ''), undefined)
  for (const [id, chord] of Object.entries(hotkeyDefaults)) {
    assert.deepEqual(checkBinding({}, id, chord), {})
    assert.equal(binding({}, id), chord)
    if (chord) assert.equal(hotkeyFor({}, chord), id)
  }
})

test('labels, tool lookup and persistence honor disabled, reassigned and previously unbound tools', () => {
  const overrides = Object.freeze({
    reader: '',
    tabs: 'Ctrl Space',
    blocker: 'F9',
    duplicate: 'F2',
    wallpaper: '',
  })
  const map = readHotkeys(overrides)
  assert.deepEqual(map, { reader: '', blocker: 'F9', duplicate: 'F2' })
  assert.equal(binding(map, 'reader'), '')
  assert.equal(keyLabel(map, 'reader'), '')
  assert.equal(keyLabel(map, 'duplicate'), 'F2')
  assert.equal(keyLabel(map, 'cleanup'), 'Ctrl + Alt + W')
  assert.equal(keyLabel(map, 'themes'), 'Ctrl + ,')
  assert.equal(hotkeyFor(map, 'F9'), 'blocker')
  assert.equal(hotkeyFor(map, 'F2'), 'duplicate')
  assert.equal(hotkeyFor(map, 'Ctrl Space'), 'tabs')
  assert.deepEqual(readHotkeys(JSON.parse(JSON.stringify(map))), map)
  map.duplicate = ''
  assert.equal(overrides.duplicate, 'F2')
  assert.equal(binding({}, 'reader'), 'F9')
})

test('conflicts account for defaults and edits while a complete swap works in either order', () => {
  assert.deepEqual(checkBinding({}, 'reader', 'Ctrl H'), { conflict: 'history' })
  assert.deepEqual(checkBinding({ history: 'F4' }, 'reader', 'F4'), { conflict: 'history' })
  assert.deepEqual(checkBinding({ history: '' }, 'reader', 'Ctrl H'), {})
  assert.deepEqual(checkBinding({ reader: 'F4' }, 'reader', 'F4'), {})
  assert.equal(validHotkeys({ reader: 'Ctrl H' }), false)
  assert.equal(validHotkeys({ reader: 'F4', history: 'F4' }), false)
  assert.deepEqual(readHotkeys({ reader: 'Ctrl H', cleanup: '' }), {})
  for (const swap of [
    { reader: 'Ctrl H', history: 'F9' },
    { history: 'F9', reader: 'Ctrl H' },
  ]) {
    assert.equal(validHotkeys(swap), true)
    assert.deepEqual(readHotkeys(swap), swap)
    assert.equal(hotkeyFor(swap, 'F9'), 'history')
    assert.equal(hotkeyFor(swap, 'Ctrl H'), 'reader')
  }
})

test('turning every tool off leaves no accidental empty binding or inherited shortcut', () => {
  const map = readHotkeys(Object.fromEntries(ids.map((id) => [id, ''])))
  assert.equal(validHotkeys(map), true)
  for (const id of ids) {
    assert.equal(binding(map, id), '')
    assert.equal(hotkeyFor(map, hotkeyDefaults[id]), undefined)
  }
})

test('recorded letters, space, comma and function keys have the same canonical spelling as stored shortcuts', () => {
  assert.equal(recordKey('w', true, true, false), 'Ctrl Alt W')
  assert.equal(recordKey('A', true, false, true), 'Ctrl Shift A')
  assert.equal(recordKey('p', true, false, false), 'Ctrl P')
  assert.equal(recordKey(' ', true, false, false), 'Ctrl Space')
  assert.equal(recordKey(',', true, false, false), 'Ctrl ,')
  assert.equal(recordKey('f10', false, false, false), 'F10')
  for (const key of [
    null,
    1,
    '',
    'Control',
    'Alt',
    'Shift',
    'Meta',
    'AltGraph',
    'Dead',
    'Process',
    'Unidentified',
    'ß',
    'ı',
    'Ctrl Shift A',
  ]) {
    assert.equal(recordKey(key, true, true, false), '')
  }
})

test('only allowed letter combinations and function keys can be assigned', () => {
  // Disable defaults so this exercises the choice of keys independently of conflicts.
  const map = Object.fromEntries(ids.map((id) => [id, '']))
  function verify(chord, allowed) {
    const assigned = { ...map, duplicate: chord }
    assert.equal(!checkBinding(map, 'duplicate', chord).error, allowed, chord)
    assert.equal(validHotkeys(assigned), allowed, chord)
    assert.equal(hotkeyFor(assigned, chord), allowed ? 'duplicate' : undefined, chord)
  }
  for (const key of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    verify(recordKey(key, true, false, false), 'BHJP'.includes(key))
    verify(recordKey(key, true, false, true), !'BCDHMNRTVWZ'.includes(key))
    verify(recordKey(key, true, true, false), key !== 'K')
    verify(recordKey(key, true, true, true), false)
    verify(recordKey(key, false, true, false), false)
    verify(recordKey(key, false, false, false), false)
  }
  for (let i = 1; i <= 24; i++) {
    verify(recordKey('F' + i, false, false, false), [1, 2, 4, 7, 8, 9, 10, 12].includes(i))
    verify(recordKey('F' + i, true, false, false), false)
  }
})

test('reserved keys remain recognizable in the editor and cannot be bound or dispatched', () => {
  const reserved = [
    recordKey('w', true, false, false),
    recordKey('Tab', true, false, true),
    recordKey('ArrowLeft', true, true, false),
    recordKey('Enter', true, false, false),
    recordKey('Escape', false, false, false),
    recordKey('1', true, false, false),
    'Ctrl Alt K',
    'Ctrl Shift H',
    'Ctrl + H',
    'ctrl h',
    'Ctrl h',
    'Ctrl  H',
    'Ctrl H ',
    'Ctrl H\n',
    'Shift Ctrl F',
    'F09',
    'Meta H',
    'AltGraph E',
    'Alt F4',
    'Ctrl +',
    'Ctrl 0',
    'Ctrl -',
  ]
  for (const chord of reserved) {
    assert.ok(chord)
    assert.match(checkBinding({}, 'reader', chord).error, /reserved/i)
    assert.equal(hotkeyFor({ reader: chord }, chord), undefined)
    assert.equal(validHotkeys({ reader: chord }), false)
  }
})

test('malformed preferences restore defaults as a whole and ignore inherited properties', () => {
  for (const id of ['unknown', 'constructor', '__proto__', 'toString', 'commands', 'find', 'hotkeys']) {
    assert.equal(binding({ [id]: 'F4' }, id), '')
    assert.ok(checkBinding({}, id, '').error)
    assert.equal(validHotkeys({ [id]: 'F4' }), false)
  }
  const inherited = Object.create({ reader: 'F4' })
  assert.equal(binding(inherited, 'reader'), 'F9')
  for (const input of [
    null,
    undefined,
    true,
    '',
    1,
    ['F4'],
    new Date(),
    new Map(),
    inherited,
    JSON.parse('{"__proto__":"F9"}'),
    { [Symbol('reader')]: '' },
    Object.defineProperty({}, 'reader', { value: 'F4' }),
    {
      get reader() {
        throw new Error('must not evaluate getters')
      },
    },
    ...[1, false, null, undefined, ['F4'], { key: 'F4' }].map((reader) => ({ reader, print: '' })),
  ]) {
    assert.equal(validHotkeys(input), false)
    assert.deepEqual(readHotkeys(input), {})
  }
  assert.deepEqual(readHotkeys(Object.assign(Object.create(null), { print: '' })), { print: '' })
})
