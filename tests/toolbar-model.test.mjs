import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultToolbar,
  maxToolbar,
  moveToolbar,
  privateToolbar,
  readToolbar,
  splitToolbar,
  toolbarAllowed,
  toolbarCapacity,
  toolbarPresets,
  validToolbar,
} from '../src/toolbar-model.ts'

const classic = ['split', 'vault', 'bookmarks', 'history', 'media', 'downloads']
const full = Object.freeze([...classic, 'commands', 'print', 'themes', 'across', 'capture', 'find'])

test('toolbar preferences preserve order and intentional empty layouts without sharing arrays', () => {
  assert.deepEqual(defaultToolbar, classic)
  assert.equal(full.length, maxToolbar)
  for (const input of [[], ['find', 'commands'], full]) {
    const restored = readToolbar(input)
    assert.deepEqual(restored, input)
    assert.notEqual(restored, input)
    assert.equal(validToolbar(restored, false), true)
  }
})

test('invalid layouts fall back to an independent Classic layout', () => {
  for (const input of [
    undefined,
    null,
    'split',
    { 0: 'split', length: 1 },
    [null],
    [1],
    [['split']],
    Array(1),
    ['privateOptions'],
    ['commands', 'commands'],
    ['split', 'find', 'split'],
    [...full, 'tabs'],
    ['media', 'unknown'],
  ]) {
    assert.equal(validToolbar(input, false), false)
    const restored = readToolbar(input)
    assert.deepEqual(restored, classic)
    assert.notEqual(restored, defaultToolbar)
  }
})

test('both modes reject fixed address controls and unrelated identifiers', () => {
  for (const privateMode of [false, true]) {
    for (const id of ['blocker', 'reader', 'sites', 'menu', 'toolbar', '__proto__', 'constructor', {}]) {
      assert.equal(toolbarAllowed(id, privateMode), false)
      assert.equal(validToolbar([id], privateMode), false)
    }
    assert.equal(validToolbar([], privateMode), true)
    assert.equal(validToolbar(['tabs', 'tabs'], privateMode), false)
  }
})

test('Private maps the vault in place and leaves regular-only tools behind', () => {
  const regular = Object.freeze(['saved', 'split', 'readingList', 'vault', 'wallpaper', 'media'])
  assert.equal(validToolbar(regular, false), true)
  for (const id of ['saved', 'readingList', 'vault', 'wallpaper']) {
    assert.equal(validToolbar([id], true), false)
  }
  const draft = privateToolbar(regular)
  assert.deepEqual(draft, ['split', 'privateOptions', 'media'])
  assert.equal(validToolbar(draft, true), true)
  assert.equal(validToolbar(draft, false), false)
  assert.deepEqual(privateToolbar(draft), draft)
  assert.deepEqual(privateToolbar(['saved', 'wallpaper']), [])
})

test('toolbar presets work in both modes and Classic matches the original controls', () => {
  assert.deepEqual(
    toolbarPresets.map(({ name }) => name),
    ['Classic', 'Focus', 'Research', 'Media'],
  )
  assert.deepEqual(toolbarPresets[0].items, classic)
  for (const { items } of toolbarPresets) {
    assert.equal(validToolbar(items, false), true)
    assert.equal(validToolbar(privateToolbar(items), true), true)
  }
})

test('moving an item places it at the indicated final index without changing the saved order', () => {
  const items = Object.freeze(['find', 'tabs', 'media', 'history'])
  assert.deepEqual(moveToolbar(items, 0, 3), ['tabs', 'media', 'history', 'find'])
  assert.deepEqual(moveToolbar(items, 3, 0), ['history', 'find', 'tabs', 'media'])
  assert.deepEqual(moveToolbar(items, 1, 2), ['find', 'media', 'tabs', 'history'])
  assert.deepEqual(moveToolbar([], 0, 0), [])
  for (const index of [-1, 0, 0.5, 4, Infinity, NaN, '1']) {
    assert.deepEqual(moveToolbar(items, 0, index), items)
    assert.deepEqual(moveToolbar(items, index, 0), items)
  }
})

test('toolbar capacity keeps Classic visible at minimum width and adds one slot per 60 pixels', () => {
  for (const width of [NaN, Infinity, -1, 0, 799, 800, 859]) assert.equal(toolbarCapacity(width), 6)
  for (let slots = 7; slots <= maxToolbar; slots++) {
    const breakpoint = 800 + (slots - 6) * 60
    assert.equal(toolbarCapacity(breakpoint - 1), slots - 1)
    assert.equal(toolbarCapacity(breakpoint), slots)
  }
  assert.equal(toolbarCapacity(3840), maxToolbar)
})

test('More tools occupies exactly one slot only when needed and preserves the whole layout on resize', () => {
  for (const width of [800, 1024, 1159, 1160, 1600, 860, 800]) {
    const capacity = toolbarCapacity(width)
    for (let count = 0; count <= full.length; count++) {
      const items = Object.freeze(full.slice(0, count))
      const { visible, overflow } = splitToolbar(items, width)
      assert.deepEqual([...visible, ...overflow], items)
      assert.equal(overflow.length > 0, count > capacity)
      assert.equal(visible.length + Number(overflow.length > 0), Math.min(count, capacity))
    }
  }
})
